"""Georeferencing helpers: raster geotransforms, Web Mercator, the Caspian
land mask and slick outlines.

Where coordinates come from
---------------------------
Every SAR raster this app uses comes from the Sentinel Hub Process API with
``"orthorectify": True``: Copernicus range-Doppler terrain-corrects the GRD
scene (with its orbit state vectors and a DEM) and resamples it onto a
regular north-up grid in the CRS we ask for. So the raster we receive is
already geocoded; its geotransform is fully defined by the request bbox,
the CRS and the output size. That is why ``GeoTransform`` is an affine
transform and not a GCP warp: there is no slant-range geometry left in it.

What *was* wrong is which grid that is. A raster requested in CRS84
(EPSG:4326) is linear in latitude; a Leaflet ``imageOverlay`` is stretched
linearly in Web Mercator (EPSG:3857), which is not. Over the whole Caspian
(36.5-47.2 N) that put Absheron about 23 km too far north. Map overlays are
therefore requested in EPSG:3857 (see app/satellite.py), where Leaflet's
linear stretch is exact; detection tiles stay in EPSG:4326, where
pixel -> lon/lat is exact through ``GeoTransform``.

Land mask
---------
``data/caspian_coast.json`` is the Caspian's ring from Natural Earth 1:10m
land polygons (~2.5 km between vertices). ``is_water`` is a point-in-polygon
test against it. Detections whose geometry falls on land are discarded.
"""

from __future__ import annotations

import json
import math
import pathlib
from dataclasses import dataclass

import numpy as np

EARTH_RADIUS_M = 6_378_137.0  # WGS84 / EPSG:3857 sphere
METERS_PER_DEG_LAT = 110_574.0
METERS_PER_DEG_LNG_EQUATOR = 111_320.0

CRS84 = "http://www.opengis.net/def/crs/OGC/1.3/CRS84"
EPSG3857 = "http://www.opengis.net/def/crs/EPSG/0/3857"


# --------------------------------------------------------------------- #
# Web Mercator
# --------------------------------------------------------------------- #


def lonlat_to_mercator(lon: float, lat: float) -> tuple[float, float]:
    x = EARTH_RADIUS_M * math.radians(lon)
    y = EARTH_RADIUS_M * math.log(math.tan(math.pi / 4 + math.radians(lat) / 2))
    return x, y


def mercator_to_lonlat(x: float, y: float) -> tuple[float, float]:
    lon = math.degrees(x / EARTH_RADIUS_M)
    lat = math.degrees(2 * math.atan(math.exp(y / EARTH_RADIUS_M)) - math.pi / 2)
    return lon, lat


def mercator_bbox(bbox: list[float]) -> list[float]:
    """[west, south, east, north] in degrees -> the same box in EPSG:3857 metres."""
    west, south, east, north = bbox
    x0, y0 = lonlat_to_mercator(west, south)
    x1, y1 = lonlat_to_mercator(east, north)
    return [x0, y0, x1, y1]


# --------------------------------------------------------------------- #
# Raster geotransform
# --------------------------------------------------------------------- #


@dataclass(frozen=True)
class GeoTransform:
    """North-up raster covering ``bbox`` (lon/lat degrees) at width x height.

    ``crs`` says which grid the pixels are regular in: "EPSG:4326" (linear
    in lon and lat) or "EPSG:3857" (linear in Mercator metres). The bbox edges
    are pixel *edges*, as in the Process API; pixel (row, col) has its
    centre at (row + 0.5, col + 0.5)."""

    bbox: tuple[float, float, float, float]
    width: int
    height: int
    crs: str = "EPSG:4326"

    def pixel_to_lonlat(self, row: float, col: float) -> tuple[float, float]:
        """(row, col) in pixel units, where integers are pixel edges.
        Pass ``r + 0.5, c + 0.5`` for a pixel's centre."""
        west, south, east, north = self.bbox
        fx = col / self.width
        fy = row / self.height
        if self.crs == "EPSG:3857":
            x0, y0, x1, y1 = mercator_bbox([west, south, east, north])
            return mercator_to_lonlat(x0 + fx * (x1 - x0), y1 - fy * (y1 - y0))
        return west + fx * (east - west), north - fy * (north - south)

    def lonlat_to_pixel(self, lon: float, lat: float) -> tuple[float, float]:
        """Inverse of pixel_to_lonlat: (row, col) in pixel units."""
        west, south, east, north = self.bbox
        if self.crs == "EPSG:3857":
            x0, y0, x1, y1 = mercator_bbox([west, south, east, north])
            x, y = lonlat_to_mercator(lon, lat)
            return (y1 - y) / (y1 - y0) * self.height, (x - x0) / (x1 - x0) * self.width
        return (north - lat) / (north - south) * self.height, (lon - west) / (east - west) * self.width


# --------------------------------------------------------------------- #
# Land mask
# --------------------------------------------------------------------- #

_COAST_FILE = pathlib.Path(__file__).parent / "data" / "caspian_coast.json"
SEA_RING: list[list[float]] = json.loads(_COAST_FILE.read_text())["coordinates"]  # [lon, lat]
_RING = np.asarray(SEA_RING, dtype=np.float64)


def is_water(lat: float, lng: float) -> bool:
    """True when (lat, lng) is inside the Caspian Sea coastline (even-odd rule)."""
    return bool(water_mask_points(np.array([lng]), np.array([lat]))[0])


def water_mask_points(lngs: np.ndarray, lats: np.ndarray) -> np.ndarray:
    """Vectorised is_water for many points."""
    xs, ys = _RING[:, 0], _RING[:, 1]
    xj, yj = np.roll(xs, 1), np.roll(ys, 1)
    inside = np.zeros(lngs.shape, dtype=bool)
    for xi_, yi_, xj_, yj_ in zip(xs, ys, xj, yj):
        crosses = (yi_ > lats) != (yj_ > lats)
        if not crosses.any():
            continue
        with np.errstate(divide="ignore", invalid="ignore"):
            x_at = (xj_ - xi_) * (lats - yi_) / (yj_ - yi_) + xi_
        inside ^= crosses & (lngs < x_at)
    return inside


def land_fraction(ring: list[list[float]]) -> float:
    """Share of a polygon's vertices ([lon, lat]) that are on land."""
    if not ring:
        return 0.0
    pts = np.asarray(ring, dtype=np.float64)
    return float(1.0 - water_mask_points(pts[:, 0], pts[:, 1]).mean())


def detection_on_land(centroid: tuple[float, float], ring: list[list[float]] | None) -> bool:
    """The land-mask rule for detections: dropped if the centroid (lat, lng)
    is on land, or if most of the outline is."""
    lat, lng = centroid
    if not is_water(lat, lng):
        return True
    return bool(ring) and land_fraction(ring) > 0.5


# --------------------------------------------------------------------- #
# Slick outlines: pixel mask -> GeoJSON polygon
# --------------------------------------------------------------------- #

# Moore neighbourhood, clockwise starting west (row, col offsets).
_NEIGHBOURS = [(0, -1), (-1, -1), (-1, 0), (-1, 1), (0, 1), (1, 1), (1, 0), (1, -1)]


def trace_outline(mask: np.ndarray, max_steps: int = 200_000) -> list[tuple[int, int]]:
    """Outer boundary of the first connected region in ``mask`` (raster order),
    as (row, col) pixels in clockwise order, by Moore-neighbour tracing."""
    padded = np.pad(mask.astype(bool), 1)
    rows, cols = np.nonzero(padded)
    if rows.size == 0:
        return []
    start = (int(rows[0]), int(cols[0]))
    boundary = [start]
    current = start
    # We arrived at the first pixel from the west (it is the left-most of its row).
    backtrack_dir = 0
    for _ in range(max_steps):
        found = None
        for k in range(1, 9):
            d = (backtrack_dir + k) % 8
            r, c = current[0] + _NEIGHBOURS[d][0], current[1] + _NEIGHBOURS[d][1]
            if padded[r, c]:
                found = (r, c)
                # The last background cell checked, re-expressed from the new pixel.
                prev = _NEIGHBOURS[(d - 1) % 8]
                rel = (current[0] + prev[0] - r, current[1] + prev[1] - c)
                backtrack_dir = _NEIGHBOURS.index(rel)
                break
        if found is None:  # isolated pixel
            break
        # Jacob's stopping criterion: back at the start, leaving the way we first left.
        if current == start and len(boundary) > 1 and found == boundary[1]:
            break
        if found != start:
            boundary.append(found)
        current = found
    return [(r - 1, c - 1) for r, c in boundary]


def simplify(points: list[tuple[float, float]], tolerance: float) -> list[tuple[float, float]]:
    """Douglas-Peucker on an open polyline."""
    if len(points) < 3:
        return list(points)
    pts = np.asarray(points, dtype=np.float64)
    keep = np.zeros(len(pts), dtype=bool)
    keep[0] = keep[-1] = True
    stack = [(0, len(pts) - 1)]
    while stack:
        i, j = stack.pop()
        if j <= i + 1:
            continue
        a, b = pts[i], pts[j]
        seg = b - a
        norm = math.hypot(*seg)
        rel = pts[i + 1 : j] - a
        dist = np.abs(seg[0] * rel[:, 1] - seg[1] * rel[:, 0]) / norm if norm else np.hypot(rel[:, 0], rel[:, 1])
        k = int(np.argmax(dist))
        if dist[k] > tolerance:
            keep[i + 1 + k] = True
            stack += [(i, i + 1 + k), (i + 1 + k, j)]
    return [tuple(p) for p in pts[keep]]


def outline_px(mask: np.ndarray, tolerance_px: float = 1.0, max_vertices: int = 160) -> list[tuple[float, float]]:
    """Simplified outer outline of ``mask`` in pixel units (row, col), through
    pixel centres. Falls back to the bounding box for slivers."""
    boundary = trace_outline(mask)
    ys, xs = np.nonzero(mask)
    if len(boundary) < 3 or ys.size == 0:
        if ys.size == 0:
            return []
        r0, r1, c0, c1 = ys.min(), ys.max() + 1, xs.min(), xs.max() + 1
        return [(float(r0), float(c0)), (float(r0), float(c1)), (float(r1), float(c1)), (float(r1), float(c0))]
    pts = [(r + 0.5, c + 0.5) for r, c in boundary]
    closed = pts + [pts[0]]
    tol = tolerance_px
    out = simplify(closed, tol)
    while len(out) > max_vertices:
        tol *= 1.6
        out = simplify(closed, tol)
    out = out[:-1] if len(out) > 1 and out[0] == out[-1] else out
    return [(float(r), float(c)) for r, c in out]


def centroid_px(mask: np.ndarray) -> tuple[float, float] | None:
    """Centre of mass of a mask, (row, col) in pixel units (pixel centres)."""
    ys, xs = np.nonzero(mask)
    if ys.size == 0:
        return None
    return float(ys.mean() + 0.5), float(xs.mean() + 0.5)


def polygon_from_px(outline: list[tuple[float, float]], transform: GeoTransform) -> dict | None:
    """Pixel outline -> GeoJSON Polygon ([lon, lat] order, closed ring,
    counter-clockwise per RFC 7946)."""
    if len(outline) < 3:
        return None
    ring = [list(transform.pixel_to_lonlat(r, c)) for r, c in outline]
    ring = [[round(lon, 6), round(lat, 6)] for lon, lat in ring]
    if _signed_area(ring) < 0:
        ring.reverse()
    ring.append(ring[0])
    return {"type": "Polygon", "coordinates": [ring]}


def _signed_area(ring: list[list[float]]) -> float:
    return sum(a[0] * b[1] - b[0] * a[1] for a, b in zip(ring, ring[1:] + ring[:1])) / 2


def polygon_area_m2(geometry: dict) -> float:
    """Approximate area of a small GeoJSON Polygon (outer ring), using a local
    equirectangular projection at its mean latitude."""
    ring = geometry["coordinates"][0]
    lat0 = math.radians(sum(p[1] for p in ring) / len(ring))
    kx = METERS_PER_DEG_LNG_EQUATOR * math.cos(lat0)
    pts = [[p[0] * kx, p[1] * METERS_PER_DEG_LAT] for p in ring]
    return abs(_signed_area(pts))
