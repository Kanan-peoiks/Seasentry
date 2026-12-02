"""Fetches a real Sentinel-1 SAR tile from the Copernicus Data Space
Ecosystem's Sentinel Hub Process API, for a small area around a point.

Stdlib urllib only (no requests/httpx dependency) — matches slack_util.py's
style. Two calls: an OAuth client-credentials token, then the Process API
itself, which returns raw image bytes.
"""

import io
import json
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from typing import Optional

from PIL import Image, ImageChops, ImageDraw, ImageFilter

from app import geo
from app.config import settings

_TOKEN_URL = "https://identity.dataspace.copernicus.eu/auth/realms/CDSE/protocol/openid-connect/token"
_PROCESS_URL = "https://sh.dataspace.copernicus.eu/api/v1/process"

# Dual-polarization (VV + VH) output, dB-scaled and packed into a 3-channel
# image: R=VV, G=VH, B=VV-VH contrast. Chosen over single-band VV for two
# reasons: (1) cross-polarization (VH) is more oil-discriminative than VV
# alone — an established finding in SAR oil-spill literature, since VH is
# less sensitive to wind-roughened "look-alike" patches that fool VV-only
# analysis; (2) a 3-channel image is directly usable by a standard
# ImageNet-style CNN input later (see ML_INTEGRATION.md), whereas a
# single-band image would need reshaping first. dB (log) scaling is used
# because linear radar backscatter has a huge dynamic range that clips
# poorly into 8-bit; dB compresses it into a usable, roughly-linear range.
# The -25..0 / -30..-5 / 0..15 dB clamp ranges below are reasonable
# approximations for Sentinel-1 GRD sea-surface backscatter, not a
# radiometrically calibrated model — documented here rather than tuned
# against ground truth, same as the rest of spill_detect.py's heuristics.
#
# A 4th (alpha) band carries Sentinel Hub's dataMask: 0 outside the radar
# swath, 255 inside. Without it, "no data" and "water so dark it clipped to
# the floor" are both pure black, and the detector had to guess which is
# which. spill_detect.py reads the alpha band when it is present.
_EVALSCRIPT = """
//VERSION=3
function setup() {
  return {
    input: ["VV", "VH", "dataMask"],
    output: { bands: 4, sampleType: "UINT8" }
  };
}
function toDb(x) {
  return 10 * Math.log10(Math.max(x, 1e-5));
}
function normalize(db, minDb, maxDb) {
  var clamped = Math.min(Math.max(db, minDb), maxDb);
  return Math.round(((clamped - minDb) / (maxDb - minDb)) * 255);
}
function evaluatePixel(sample) {
  var vvDb = toDb(sample.VV);
  var vhDb = toDb(sample.VH);
  var r = normalize(vvDb, -25, 0);
  var g = normalize(vhDb, -30, -5);
  var b = normalize(vvDb - vhDb, 0, 15);
  return [r, g, b, sample.dataMask * 255];
}
"""


class SatelliteFetchError(Exception):
    """Real image fetch failed — bad/missing credentials, no Sentinel-1 pass
    over the area in the lookback window, or a Copernicus-side error."""


def _get_token() -> str:
    if not settings.copernicus_client_id or not settings.copernicus_client_secret:
        raise SatelliteFetchError(
            "Copernicus credentials are not configured (COPERNICUS_CLIENT_ID/SECRET)."
        )

    data = urllib.parse.urlencode(
        {
            "client_id": settings.copernicus_client_id,
            "client_secret": settings.copernicus_client_secret,
            "grant_type": "client_credentials",
        }
    ).encode()
    request = urllib.request.Request(
        _TOKEN_URL,
        data=data,
        method="POST",
        headers={"Content-Type": "application/x-www-form-urlencoded"},
    )
    try:
        with urllib.request.urlopen(request, timeout=20) as response:
            return json.loads(response.read())["access_token"]
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:200]
        raise SatelliteFetchError(f"Copernicus login failed ({e.code}): {detail}") from e
    except urllib.error.URLError as e:
        raise SatelliteFetchError(f"Could not reach Copernicus: {e.reason}") from e


def tile_bbox(lat: float, lng: float, half_width_deg: float) -> list[float]:
    """[west, south, east, north] of a detection tile. The tile is requested
    in CRS84 over exactly this box, so app.geo.GeoTransform(bbox, w, h) is its
    exact pixel -> lon/lat transform."""
    return [lng - half_width_deg, lat - half_width_deg, lng + half_width_deg, lat + half_width_deg]


def fetch_sar_tile(
    lat: float,
    lng: float,
    half_width_deg: float = 0.03,
    size_px: int = 512,
    lookback_days: int = 30,
    from_date: Optional[str] = None,
    to_date: Optional[str] = None,
) -> bytes:
    """Returns raw PNG bytes of a 4-band (VV/VH/contrast + dataMask alpha, see _EVALSCRIPT)
    Sentinel-1 GRD tile centered on (lat, lng), from the most recent pass
    within the search window. By default that window is the last
    lookback_days; pass from_date/to_date (plain "YYYY-MM-DD" strings, as
    picked in the dashboard's date-range fields) to search a specific range
    instead — useful since Sentinel-1's revisit time over a point is
    roughly 6-12 days, so "most recent" isn't always what's wanted. Raises
    SatelliteFetchError if no image can be produced."""
    token = _get_token()
    bbox = tile_bbox(lat, lng, half_width_deg)
    now = datetime.now(timezone.utc)

    if from_date and to_date:
        time_from = f"{from_date}T00:00:00Z"
        time_to = f"{to_date}T23:59:59Z"
    else:
        time_from = (now - timedelta(days=lookback_days)).strftime("%Y-%m-%dT%H:%M:%SZ")
        time_to = now.strftime("%Y-%m-%dT%H:%M:%SZ")

    payload = {
        "input": {
            "bounds": {
                "bbox": bbox,
                "properties": {"crs": "http://www.opengis.net/def/crs/OGC/1.3/CRS84"},
            },
            "data": [
                {
                    "type": "sentinel-1-grd",
                    "dataFilter": {
                        "timeRange": {"from": time_from, "to": time_to},
                        "acquisitionMode": "IW",
                        "polarization": "DV",
                        "mosaickingOrder": "mostRecent",
                    },
                    # Terrain-corrected (orthorectified) sigma0, so the tile
                    # lines up with the map and backscatter is comparable
                    # between passes. Note: orthorectification costs more
                    # Copernicus processing units per request.
                    "processing": {"orthorectify": True, "backCoefficient": "SIGMA0_ELLIPSOID"},
                }
            ],
        },
        "output": {
            "width": size_px,
            "height": size_px,
            "responses": [{"identifier": "default", "format": {"type": "image/png"}}],
        },
        "evalscript": _EVALSCRIPT,
    }

    request = urllib.request.Request(
        _PROCESS_URL,
        data=json.dumps(payload).encode(),
        method="POST",
        headers={
            "Authorization": f"Bearer {token}",
            "Content-Type": "application/json",
            "Accept": "image/png",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:300]
        raise SatelliteFetchError(f"Sentinel Hub request failed ({e.code}): {detail}") from e
    except urllib.error.URLError as e:
        raise SatelliteFetchError(f"Could not reach Sentinel Hub: {e.reason}") from e


# --------------------------------------------------------------------- #
# Map overview: the latest Sentinel-1 pass over a whole area, for display
# --------------------------------------------------------------------- #

_CATALOG_URL = "https://sh.dataspace.copernicus.eu/api/v1/catalog/1.0.0/search"

# Plain VV backscatter in grayscale (oil-damped water is dark), stretched over
# -25..-5 dB where sea-surface backscatter sits. Second band is the dataMask,
# so areas the pass did not cover come out transparent on the map.
_OVERVIEW_EVALSCRIPT = """
//VERSION=3
function setup() {
  return { input: ["VV", "dataMask"], output: { bands: 2, sampleType: "UINT8" } };
}
function evaluatePixel(s) {
  var db = 10 * Math.log(Math.max(s.VV, 1e-5)) / Math.LN10;
  var v = Math.max(0, Math.min(1, (db + 25) / 20));
  return [v * 255, s.dataMask * 255];
}
"""


def _post_json(url: str, token: str, payload: dict, accept: str, timeout: int) -> bytes:
    request = urllib.request.Request(
        url,
        data=json.dumps(payload).encode(),
        method="POST",
        headers={"Authorization": f"Bearer {token}", "Content-Type": "application/json", "Accept": accept},
    )
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            return response.read()
    except urllib.error.HTTPError as e:
        detail = e.read().decode(errors="replace")[:300]
        raise SatelliteFetchError(f"Sentinel Hub request failed ({e.code}): {detail}") from e
    except urllib.error.URLError as e:
        raise SatelliteFetchError(f"Could not reach Sentinel Hub: {e.reason}") from e


def _clip_area(ring: list[list[float]], bbox: list[float]) -> float:
    """Area (deg²) of a lon/lat polygon ring clipped to bbox (Sutherland-Hodgman)."""
    west, south, east, north = bbox
    edges = [
        (lambda p: p[0] >= west, lambda a, b: (west, a[1] + (b[1] - a[1]) * (west - a[0]) / (b[0] - a[0]))),
        (lambda p: p[0] <= east, lambda a, b: (east, a[1] + (b[1] - a[1]) * (east - a[0]) / (b[0] - a[0]))),
        (lambda p: p[1] >= south, lambda a, b: (a[0] + (b[0] - a[0]) * (south - a[1]) / (b[1] - a[1]), south)),
        (lambda p: p[1] <= north, lambda a, b: (a[0] + (b[0] - a[0]) * (north - a[1]) / (b[1] - a[1]), north)),
    ]
    points = [tuple(pt[:2]) for pt in ring]
    for inside, cross in edges:
        if not points:
            return 0.0
        clipped = []
        for i, current in enumerate(points):
            previous = points[i - 1]
            if inside(current):
                if not inside(previous):
                    clipped.append(cross(previous, current))
                clipped.append(current)
            elif inside(previous):
                clipped.append(cross(previous, current))
        points = clipped
    return abs(sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(points, points[1:] + points[:1]))) / 2


def best_pass(token: str, bbox: list[float], lookback_days: int, min_coverage: float = 0.6) -> tuple[datetime, float]:
    """Most recent Sentinel-1 IW pass that covers at least min_coverage of
    bbox (scenes from one orbit, minutes apart, are counted together).
    Falls back to the best-covering pass if none reaches the threshold.
    Returns (acquisition time, covered fraction)."""
    now = datetime.now(timezone.utc)
    start = now - timedelta(days=lookback_days)
    body = {
        "collections": ["sentinel-1-grd"],
        "bbox": bbox,
        "datetime": f"{start:%Y-%m-%dT%H:%M:%SZ}/{now:%Y-%m-%dT%H:%M:%SZ}",
        "limit": 100,
        "filter": "sar:instrument_mode = 'IW'",
        "filter-lang": "cql2-text",
        "fields": {"include": ["properties.datetime", "geometry"], "exclude": []},
    }
    found = json.loads(_post_json(_CATALOG_URL, token, body, "application/geo+json, application/json", 30))
    scenes = []
    for feature in found.get("features", []):
        when = datetime.strptime(feature["properties"]["datetime"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
        geometry = feature.get("geometry") or {}
        polygons = geometry.get("coordinates", [])
        if geometry.get("type") == "Polygon":
            polygons = [polygons]
        area = sum(_clip_area(poly[0], bbox) for poly in polygons if poly)
        scenes.append((when, area))
    if not scenes:
        raise SatelliteFetchError(f"No Sentinel-1 pass over this area in the last {lookback_days} days.")

    # Group scenes of the same orbit pass (acquired within 10 minutes).
    scenes.sort()
    passes: list[list] = []
    for when, area in scenes:
        if passes and when - passes[-1][0] <= timedelta(minutes=10):
            passes[-1][0] = when
            passes[-1][1] += area
        else:
            passes.append([when, area])
    bbox_area = (bbox[2] - bbox[0]) * (bbox[3] - bbox[1])
    ranked = [(when, min(1.0, area / bbox_area)) for when, area in passes]
    good = [p for p in ranked if p[1] >= min_coverage]
    return max(good) if good else max(ranked, key=lambda p: (p[1], p[0]))


def _render_map_png(token: str, bbox: list[float], width: int, height: int, time_from: datetime, time_to: datetime, timeout: int) -> bytes:
    """Grayscale VV + dataMask over bbox, rendered on the Web Mercator
    (EPSG:3857) grid. Leaflet draws an imageOverlay by stretching it linearly
    in Mercator between its corner coordinates, so only a Mercator raster
    lands where it belongs; a CRS84 raster of the whole Caspian came out
    ~23 km north around Absheron. See app/geo.py."""
    payload = {
        "input": {
            "bounds": {"bbox": geo.mercator_bbox(bbox), "properties": {"crs": geo.EPSG3857}},
            "data": [
                {
                    "type": "sentinel-1-grd",
                    "dataFilter": {
                        "timeRange": {"from": f"{time_from:%Y-%m-%dT%H:%M:%SZ}", "to": f"{time_to:%Y-%m-%dT%H:%M:%SZ}"},
                        "acquisitionMode": "IW",
                        "polarization": "DV",
                        "mosaickingOrder": "mostRecent",
                    },
                    # Range-Doppler terrain correction: the GRD scene is geocoded
                    # by Copernicus before it is resampled onto our grid.
                    "processing": {"orthorectify": True, "backCoefficient": "SIGMA0_ELLIPSOID"},
                }
            ],
        },
        "output": {"width": width, "height": height, "responses": [{"identifier": "default", "format": {"type": "image/png"}}]},
        "evalscript": _OVERVIEW_EVALSCRIPT,
    }
    return _post_json(_PROCESS_URL, token, payload, "image/png", timeout)


def map_size(bbox: list[float], *, width: int | None = None, height: int | None = None) -> tuple[int, int]:
    """Output size with square pixels on the Mercator grid."""
    x0, y0, x1, y1 = geo.mercator_bbox(bbox)
    ratio = (x1 - x0) / (y1 - y0)
    if width:
        return width, round(width / ratio)
    assert height
    return round(height * ratio), height


def fetch_sar_overview(
    bbox: list[float], width: int, height: int, lookback_days: int = 14
) -> tuple[bytes, datetime]:
    """Returns (PNG bytes, acquisition time) for the most recent Sentinel-1
    pass that covers most of bbox (see best_pass): grayscale VV with a dataMask
    alpha band, on the EPSG:3857 grid. Only that one pass is rendered (a
    2-hour window around it), so the image always matches the date shown next
    to it; parts of bbox the pass missed are transparent, which is also how
    the pass's real footprint shows on the map."""
    token = _get_token()
    acquired, _coverage = best_pass(token, bbox, lookback_days)
    png = _render_map_png(token, bbox, width, height, acquired - timedelta(hours=1), acquired + timedelta(hours=1), 90)
    return png, acquired


def fetch_sar_pass(bbox: list[float], width: int, height: int, acquired: datetime) -> bytes:
    """One specific pass (as listed by list_passes) over bbox, EPSG:3857 grid."""
    token = _get_token()
    return _render_map_png(token, bbox, width, height, acquired - timedelta(minutes=15), acquired + timedelta(minutes=15), 120)


def pass_times(token: str, bbox: list[float], lookback_days: int, max_pages: int = 10) -> list[datetime]:
    """Acquisition times of every Sentinel-1 IW scene over bbox in the window (paged)."""
    now = datetime.now(timezone.utc)
    start = now - timedelta(days=lookback_days)
    body = {
        "collections": ["sentinel-1-grd"],
        "bbox": bbox,
        "datetime": f"{start:%Y-%m-%dT%H:%M:%SZ}/{now:%Y-%m-%dT%H:%M:%SZ}",
        "limit": 100,
        "filter": "sar:instrument_mode = 'IW'",
        "filter-lang": "cql2-text",
        "fields": {"include": ["properties.datetime"], "exclude": []},
    }
    times: list[datetime] = []
    for _ in range(max_pages):
        found = json.loads(_post_json(_CATALOG_URL, token, body, "application/geo+json, application/json", 30))
        times += [
            datetime.strptime(f["properties"]["datetime"], "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)
            for f in found.get("features", [])
        ]
        next_token = (found.get("context") or {}).get("next")
        if not next_token:
            break
        body["next"] = next_token
    return sorted(times)


def list_passes(bbox: list[float], lookback_days: int) -> list[datetime]:
    """Sentinel-1 IW passes over bbox in the window, newest first. Scenes of
    the same orbit (acquired within 10 minutes) count as one pass, stamped
    with the time of its first scene."""
    token = _get_token()
    passes: list[datetime] = []
    for when in pass_times(token, bbox, lookback_days):
        if not passes or when - passes[-1] > timedelta(minutes=10):
            passes.append(when)
    return sorted(passes, reverse=True)


def fetch_sar_mosaic(
    bbox: list[float], width: int, height: int, lookback_days: int = 14
) -> tuple[bytes, datetime, datetime]:
    """Returns (PNG bytes, oldest pass, newest pass) for a mosaic of every
    Sentinel-1 pass over bbox in the window, newest on top, on the EPSG:3857
    grid. One pass never covers a whole sea, so this is the way to show all
    of it; the date range is returned so the map can say which days it is
    built from."""
    token = _get_token()
    times = pass_times(token, bbox, lookback_days)
    if not times:
        raise SatelliteFetchError(f"No Sentinel-1 pass over this area in the last {lookback_days} days.")
    png = _render_map_png(token, bbox, width, height, times[0] - timedelta(hours=1), times[-1] + timedelta(hours=1), 120)
    return png, times[0], times[-1]


# --------------------------------------------------------------------- #
# Sea mask: show radar over the water only, so the base map shows the land
# --------------------------------------------------------------------- #

def mask_to_sea(png_bytes: bytes, bbox: list[float], margin_px: int = 5, crs: str = "EPSG:3857") -> bytes:
    """Makes everything outside the Caspian coastline transparent. The
    coastline is Natural Earth's (about 2.5 km between points), so the mask is
    grown by a few pixels to keep near-shore water and platforms visible.
    The coastline is projected with the raster's own geotransform, so the
    mask and the radar line up whichever grid the image is on."""
    image = Image.open(io.BytesIO(png_bytes)).convert("LA")
    width, height = image.size
    transform = geo.GeoTransform(tuple(bbox), width, height, crs)
    points = [transform.lonlat_to_pixel(lon, lat)[::-1] for lon, lat in geo.SEA_RING]
    sea = Image.new("L", (width, height), 0)
    ImageDraw.Draw(sea).polygon(points, fill=255)
    if margin_px:
        sea = sea.filter(ImageFilter.MaxFilter(margin_px * 2 + 1))
    gray, alpha = image.split()
    alpha = ImageChops.darker(alpha, sea)
    buf = io.BytesIO()
    Image.merge("LA", (gray, alpha)).save(buf, format="PNG", optimize=True)
    return buf.getvalue()
