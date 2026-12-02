"""Georeferencing sanity tests: known points, the land mask, the raster
geotransforms and the detection pipeline end to end.

The key guarantee: a detection must never be placed on land. These tests
fail if the coordinate pipeline (pixel -> lon/lat), the lat/lng order, the
map-overlay projection or the land mask regresses.
"""

import io
import json
import math

import numpy as np
import pytest
from PIL import Image

from app import geo
from app.routers import detect as detect_router
from app.satellite import mask_to_sea, tile_bbox
from app.seed import DEMO_INCIDENTS
from app.spill_detect import analyze_tile

from tests.test_spill_detect import HALF_WIDTH, SIZE, slick_tile

# --------------------------------------------------------------------- #
# Known points
# --------------------------------------------------------------------- #

WATER = {
    "Neft Daşları": (40.2, 50.8),
    "Neft Daşları platforms (incident #003)": (40.27, 50.82),
    "Baku Bay": (40.345, 49.88),
    "Shah Deniz": (39.95, 50.18),
    "ACG": (40.1, 51.28),
    "mid-Caspian": (41.5, 51.0),
}
LAND = {
    "Baku city centre": (40.4093, 49.8671),
    "Sangachal terminal": (40.185, 49.475),
    "Sumgait": (40.59, 49.66),
    "Tbilisi (far inland)": (41.7151, 44.8271),
    "Aktau town": (43.65, 51.17),
}


@pytest.mark.parametrize("name", WATER)
def test_known_offshore_points_are_water(name):
    lat, lng = WATER[name]
    assert geo.is_water(lat, lng), f"{name} ({lat}N {lng}E) should be in the Caspian"


@pytest.mark.parametrize("name", LAND)
def test_known_onshore_points_are_land(name):
    lat, lng = LAND[name]
    assert not geo.is_water(lat, lng), f"{name} ({lat}N {lng}E) should be on land"


def test_swapped_lat_lng_is_caught():
    """Neft Daşları with lat and lng swapped (50.8N 40.2E) is far inland."""
    assert not geo.is_water(50.8, 40.2)


@pytest.mark.parametrize("row", DEMO_INCIDENTS, ids=lambda r: r["display_id"])
def test_seed_incidents_are_on_water(row):
    assert geo.is_water(row["lat"], row["lng"]), f"seed {row['display_id']} is on land"


# --------------------------------------------------------------------- #
# Geotransforms
# --------------------------------------------------------------------- #


def test_crs84_tile_transform_corners_and_centre():
    bbox = tuple(tile_bbox(40.2, 50.8, 0.03))
    t = geo.GeoTransform(bbox, 512, 512)
    assert t.pixel_to_lonlat(0, 0) == pytest.approx((50.77, 40.23))
    assert t.pixel_to_lonlat(512, 512) == pytest.approx((50.83, 40.17))
    assert t.pixel_to_lonlat(256, 256) == pytest.approx((50.8, 40.2))


def test_geojson_is_lng_lat_ordered():
    t = geo.GeoTransform(tuple(tile_bbox(40.2, 50.8, 0.03)), 100, 100)
    poly = geo.polygon_from_px([(10, 10), (10, 20), (20, 20), (20, 10)], t)
    lng, lat = poly["coordinates"][0][0]
    assert 50.7 < lng < 50.9 and 40.1 < lat < 40.3
    assert poly["coordinates"][0][0] == poly["coordinates"][0][-1]


def test_mercator_transform_round_trips():
    t = geo.GeoTransform((46.6, 36.5, 54.9, 47.2), 1000, 1500, "EPSG:3857")
    row, col = t.lonlat_to_pixel(50.8, 40.27)
    assert t.pixel_to_lonlat(row, col) == pytest.approx((50.8, 40.27))


def test_linear_latitude_stretch_would_misplace_absheron():
    """Documents the original bug: placing a CRS84 row on a Mercator overlay
    linearly puts 40.27N about 23 km too far north. The Mercator grid fixes it."""
    south, north = 36.5, 47.2
    row_fraction = (north - 40.27) / (north - south)  # where 40.27N is in a CRS84 image
    _, y0 = geo.lonlat_to_mercator(0, south)
    _, y1 = geo.lonlat_to_mercator(0, north)
    _, shown_lat = geo.mercator_to_lonlat(0, y1 - row_fraction * (y1 - y0))
    assert (shown_lat - 40.27) * 111 > 20
    t = geo.GeoTransform((46.6, south, 54.9, north), 100, 100, "EPSG:3857")
    assert t.pixel_to_lonlat(*t.lonlat_to_pixel(50.8, 40.27))[1] == pytest.approx(40.27)


def test_sea_mask_keeps_water_and_clears_land_on_mercator_grid():
    bbox = [49.2, 39.8, 51.0, 40.8]
    width, height = 360, 260
    png = io.BytesIO()
    Image.new("LA", (width, height), (128, 255)).save(png, format="PNG")
    masked = Image.open(io.BytesIO(mask_to_sea(png.getvalue(), bbox, margin_px=0, crs="EPSG:3857")))
    alpha = np.asarray(masked.getchannel("A"))
    t = geo.GeoTransform(tuple(bbox), width, height, "EPSG:3857")
    for lat, lng in [WATER["Neft Daşları"], WATER["Baku Bay"]]:
        r, c = t.lonlat_to_pixel(lng, lat)
        assert alpha[int(r), int(c)] == 255
    for lat, lng in [LAND["Baku city centre"], LAND["Sangachal terminal"]]:
        r, c = t.lonlat_to_pixel(lng, lat)
        assert alpha[int(r), int(c)] == 0


# --------------------------------------------------------------------- #
# Outlines
# --------------------------------------------------------------------- #


def test_outline_of_ellipse_matches_its_area():
    yy, xx = np.mgrid[0:200, 0:200]
    blob = ((yy - 100) / 30) ** 2 + ((xx - 90) / 70) ** 2 < 1
    t = geo.GeoTransform(tuple(tile_bbox(40.2, 50.8, 0.03)), 200, 200)
    poly = geo.polygon_from_px(geo.outline_px(blob), t)
    px_m2 = (0.06 * geo.METERS_PER_DEG_LAT / 200) * (0.06 * geo.METERS_PER_DEG_LNG_EQUATOR * math.cos(math.radians(40.2)) / 200)
    assert geo.polygon_area_m2(poly) == pytest.approx(blob.sum() * px_m2, rel=0.08)


def test_outline_is_closed_and_counter_clockwise():
    mask = np.zeros((30, 30), bool)
    mask[5:20, 8:25] = True
    t = geo.GeoTransform((50.0, 40.0, 50.1, 40.1), 30, 30)
    ring = geo.polygon_from_px(geo.outline_px(mask), t)["coordinates"][0]
    assert ring[0] == ring[-1]
    assert geo._signed_area(ring[:-1]) > 0


# --------------------------------------------------------------------- #
# Detection pipeline end to end (no network)
# --------------------------------------------------------------------- #


def _geolocated(lat, lng, seed=3):
    tile, truth = slick_tile(seed=seed)
    result = analyze_tile(tile, lat, HALF_WIDTH)
    assert result.found
    t = geo.GeoTransform(tuple(tile_bbox(lat, lng, HALF_WIDTH)), SIZE, SIZE)
    centroid, polygon = detect_router.geolocate(result, t)
    return result, truth, t, centroid, polygon


def test_detection_centroid_is_on_the_slick_not_the_scan_point():
    result, truth, t, centroid, polygon = _geolocated(*WATER["Neft Daşları"])
    ys, xs = np.nonzero(truth)
    true_lng, true_lat = t.pixel_to_lonlat(ys.mean() + 0.5, xs.mean() + 0.5)
    assert centroid == pytest.approx((true_lat, true_lng), abs=0.002)  # ~200 m
    assert polygon["type"] == "Polygon"
    json.dumps(polygon)


def test_detection_off_neft_daslari_is_kept():
    _, _, _, centroid, polygon = _geolocated(*WATER["Neft Daşları"])
    assert geo.is_water(*centroid)
    assert not geo.detection_on_land(centroid, polygon["coordinates"][0])


def test_detection_over_baku_is_dropped_by_the_land_mask():
    _, _, _, centroid, polygon = _geolocated(*LAND["Baku city centre"])
    assert geo.detection_on_land(centroid, polygon["coordinates"][0])


class _FakeQuery:
    def order_by(self, *_):
        return self

    def limit(self, *_):
        return self

    def all(self):
        return []


class _FakeDb:
    def __init__(self):
        self.added = []

    def add(self, row):
        self.added.append(row)

    def commit(self):
        pass


@pytest.mark.parametrize("place, expect_created", [("Baku city centre", False), ("Neft Daşları", True)])
def test_detect_endpoint_never_creates_an_incident_on_land(monkeypatch, caplog, place, expect_created):
    lat, lng = {**WATER, **LAND}[place]
    tile, _ = slick_tile(seed=3)
    monkeypatch.setattr(detect_router, "fetch_sar_tile", lambda *a, **k: tile)
    created = []

    def fake_create(db, payload):
        created.append(payload)
        return type("Row", (), {"id": "x"})()

    monkeypatch.setattr(detect_router, "create_incident_row", fake_create)
    monkeypatch.setattr(detect_router, "DetectResponse", lambda **kw: kw)
    user = type("U", (), {"name": "tester"})()
    request = detect_router.DetectRequest(lat=lat, lng=lng)
    with caplog.at_level("WARNING", logger="seasentry.detect"):
        response = detect_router.detect(request, db=_FakeDb(), current_user=user)

    assert response["created"] is expect_created
    if expect_created:
        payload = created[0]
        assert geo.is_water(payload.lat, payload.lng), "a detection was placed on land"
        assert payload.geometry and payload.geometry["type"] == "Polygon"
    else:
        assert not created
        assert response["dropped_on_land"] is True
        assert "Land mask dropped a detection" in caplog.text
