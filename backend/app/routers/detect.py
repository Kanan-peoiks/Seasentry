"""Real (non-ML) oil-spill detection pass.

Fetches an actual current Sentinel-1 SAR tile for a given point (via
app/satellite.py's Copernicus/Sentinel Hub integration) and runs a classical
computer-vision heuristic (app/spill_detect.py) over the real pixels to look
for a dark-signature blob. This is deliberately NOT a trained model — see
backend/ML_INTEGRATION.md for the plan to replace spill_detect.analyze_tile()
with real inference; nothing else here needs to change for that swap.

When the heuristic's confidence clears DETECTION_THRESHOLD, this creates a
real incident through the exact same path POST /incidents uses
(create_incident_row in routers/incidents.py) — it shows up in the normal
review queue identically to a manually-reported or (eventually) ML-detected
one. Below threshold, nothing is created — a demo full of unconfirmed noise
would erode trust in the human-review workflow.
"""

import base64
import io
import logging
import time

import numpy as np
from fastapi import APIRouter, Depends, HTTPException
from PIL import Image, ImageDraw
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app import geo, models, schemas
from app.deps import get_db, get_current_user, require_operator
from app.routers.incidents import create_incident_row
from app.satellite import SatelliteFetchError, fetch_sar_tile, tile_bbox
from app.spill_detect import DetectionResult, analyze_tile

router = APIRouter(prefix="/detect", tags=["detect"])
logger = logging.getLogger("seasentry.detect")

DETECTION_THRESHOLD = 0.5
HALF_WIDTH_DEG = 0.03  # ~3km either side of the requested point


class DetectRequest(schemas.CamelModel):
    lat: float
    lng: float
    port_id: str | None = None
    # Plain "YYYY-MM-DD" strings from the dashboard's date-range fields —
    # both or neither. Omitted, fetch_sar_tile falls back to its own
    # "most recent pass in the last 30 days" default.
    from_date: str | None = None
    to_date: str | None = None


def _display_png(tile_png: bytes) -> bytes:
    """The image a specialist looks at: plain VV backscatter in grayscale,
    the way radar imagery is normally read (oil-damped water is dark).

    The fetched tile packs VV into the R channel over -25..0 dB (see
    app/satellite.py). Here it is stretched over -25..-5 dB, where sea
    surface backscatter actually sits, so slicks stand out. Pixels outside
    the radar swath (alpha 0) stay black."""
    image = Image.open(io.BytesIO(tile_png))
    vv = np.asarray(image.convert("RGB"), dtype=np.float32)[:, :, 0]
    vv_db = -25.0 + (vv / 255.0) * 25.0
    gray = np.clip((vv_db + 25.0) / 20.0, 0.0, 1.0) * 255.0
    if image.mode == "RGBA":
        gray[np.asarray(image.getchannel("A")) == 0] = 0
    buf = io.BytesIO()
    Image.fromarray(gray.astype(np.uint8), mode="L").save(buf, format="PNG")
    return buf.getvalue()


def _draw_overlay(display_png: bytes, result: DetectionResult) -> str:
    """Returns a base64 PNG: the grayscale display image with the detected
    slick's outline in red (or, without an outline, a rectangle around it),
    so the overlay panel shows something real instead of a second copy of
    the plain image."""
    image = Image.open(io.BytesIO(display_png)).convert("RGB")
    draw = ImageDraw.Draw(image)
    if result.outline_px and len(result.outline_px) >= 3:
        points = [(col, row) for row, col in result.outline_px]
        draw.line(points + points[:1], fill=(255, 60, 60), width=3, joint="curve")
    elif result.bbox_px:
        row_min, row_max, col_min, col_max = result.bbox_px
        draw.rectangle([col_min, row_min, col_max, row_max], outline=(255, 60, 60), width=3)
    buf = io.BytesIO()
    image.save(buf, format="PNG")
    return base64.b64encode(buf.getvalue()).decode("ascii")


def geolocate(result: DetectionResult, transform: geo.GeoTransform) -> tuple[tuple[float, float], dict | None]:
    """Detector pixels -> the slick's (lat, lng) centroid and GeoJSON outline,
    through the tile's geotransform. The tile is an orthorectified CRS84 grid
    (app/satellite.py), so this affine transform is exact; see app/geo.py."""
    if result.centroid_px:
        lng, lat = transform.pixel_to_lonlat(*result.centroid_px)
    else:
        west, south, east, north = transform.bbox
        lng, lat = (west + east) / 2, (south + north) / 2
    geometry = geo.polygon_from_px(result.outline_px or [], transform)
    return (round(lat, 6), round(lng, 6)), geometry


class DetectResponse(schemas.CamelModel):
    created: bool
    ai_probability: float
    area_m2: float = 0.0
    reason: str | None = None
    # True when the detector found something but the land mask discarded it.
    dropped_on_land: bool = False
    incident: schemas.IncidentOut | None = None


@router.get("/history", response_model=list[schemas.ScanLogOut])
def scan_history(
    limit: int = 30,
    db: Session = Depends(get_db),
    _current_user: models.User = Depends(get_current_user),
):
    """Every POST /detect call ever made, most recent first — including the
    ones that found nothing, each with the real tile that was fetched. Read-
    only for any signed-in role, same reasoning as GET /incidents/ai-accuracy:
    a transparency view, not management data."""
    rows = (
        db.query(models.ScanLog)
        .order_by(desc(models.ScanLog.created_at))
        .limit(min(limit, 100))
        .all()
    )
    return rows


@router.post("", response_model=DetectResponse)
def detect(
    payload: DetectRequest,
    db: Session = Depends(get_db),
    current_user: models.User = Depends(require_operator),
):
    fetch_start = time.perf_counter()
    try:
        tile = fetch_sar_tile(
            payload.lat,
            payload.lng,
            half_width_deg=HALF_WIDTH_DEG,
            from_date=payload.from_date,
            to_date=payload.to_date,
        )
    except SatelliteFetchError as e:
        logger.warning("Satellite fetch failed for (%s, %s): %s", payload.lat, payload.lng, e)
        raise HTTPException(status_code=502, detail=f"Could not fetch satellite imagery: {e}") from e
    fetch_ms = round((time.perf_counter() - fetch_start) * 1000)

    analyze_start = time.perf_counter()
    result = analyze_tile(tile, payload.lat, HALF_WIDTH_DEG)
    analyze_ms = round((time.perf_counter() - analyze_start) * 1000)
    display = _display_png(tile)
    original_b64 = base64.b64encode(display).decode("ascii")

    reason = "No anomaly cleared the confirmation threshold in the fetched imagery."
    centroid, geometry = (payload.lat, payload.lng), None
    dropped_on_land = False
    if result.found:
        width, height = Image.open(io.BytesIO(tile)).size
        transform = geo.GeoTransform(tuple(tile_bbox(payload.lat, payload.lng, HALF_WIDTH_DEG)), width, height)
        centroid, geometry = geolocate(result, transform)
        if result.ai_probability >= DETECTION_THRESHOLD and geo.detection_on_land(
            centroid, geometry["coordinates"][0] if geometry else None
        ):
            # Land mask (Natural Earth coastline): a "slick" on land is a
            # dark field, airstrip or shadow, never oil on water.
            logger.warning(
                "Land mask dropped a detection at %.5f, %.5f (scan point %.5f, %.5f; confidence %.2f; area %.0f m2)",
                centroid[0], centroid[1], payload.lat, payload.lng, result.ai_probability, result.area_m2,
            )
            reason = "The detected dark area is on land (coastline mask), so it was discarded."
            result = DetectionResult(found=False)
            dropped_on_land = True

    if not result.found or result.ai_probability < DETECTION_THRESHOLD:
        db.add(
            models.ScanLog(
                lat=payload.lat,
                lng=payload.lng,
                from_date=payload.from_date,
                to_date=payload.to_date,
                found=False,
                ai_probability=result.ai_probability if result.found else 0.0,
                area_m2=result.area_m2 if result.found else 0.0,
                sar_image_base64=original_b64,
                requested_by=current_user.name,
            )
        )
        db.commit()
        return DetectResponse(
            created=False,
            ai_probability=result.ai_probability if result.found else 0.0,
            area_m2=result.area_m2 if result.found else 0.0,
            reason=reason,
            dropped_on_land=dropped_on_land,
        )

    risk = (
        "HIGH"
        if result.area_m2 > 800 or result.ai_probability > 0.65
        else "MEDIUM"
        if result.area_m2 > 300 or result.ai_probability > 0.45
        else "LOW"
    )

    overlay_b64 = _draw_overlay(display, result)

    incident = create_incident_row(
        db,
        schemas.IncidentCreate(
            title=f"{centroid[0]:.3f}°, {centroid[1]:.3f}° — Detected Anomaly",
            location=f"{centroid[0]:.3f}°N, {centroid[1]:.3f}°E",
            # The slick itself, not the point the operator clicked.
            lat=centroid[0],
            lng=centroid[1],
            geometry=geometry,
            area_m2=result.area_m2,
            ai_probability=result.ai_probability,
            risk=risk,
            port_id=payload.port_id,
            detection_source="Sentinel-1 SAR",
            estimated_cause="Possible oil spill — requires specialist confirmation",
            ai_summary=(
                f"Dark signature detected near the given coordinates in a real Sentinel-1 SAR "
                f"pass (classical analysis method — not yet a trained model, see "
                f"ML_INTEGRATION.md). Estimated area {result.area_m2:.0f} m², confidence "
                f"{result.ai_probability * 100:.0f}%."
            ),
            sar_image_base64=original_b64,
            sar_overlay_base64=overlay_b64,
            texture_pct=result.texture_pct,
            edge_pct=result.edge_pct,
            contrast_pct=result.contrast_pct,
            fetch_ms=fetch_ms,
            analyze_ms=analyze_ms,
        ),
    )

    db.add(
        models.ScanLog(
            lat=payload.lat,
            lng=payload.lng,
            from_date=payload.from_date,
            to_date=payload.to_date,
            found=True,
            ai_probability=result.ai_probability,
            area_m2=result.area_m2,
            sar_image_base64=original_b64,
            incident_id=incident.id,
            requested_by=current_user.name,
        )
    )
    db.commit()

    return DetectResponse(
        created=True,
        ai_probability=result.ai_probability,
        area_m2=result.area_m2,
        incident=incident,
    )
