// ============================================================
// Geometry helpers shared by the map and the incident drawer.
// GeoJSON is [lng, lat]; Leaflet is [lat, lng]. Every conversion
// between the two goes through toLatLngs() so the order is swapped
// in exactly one place.
// ============================================================

import type { Incident, PolygonGeometry } from "@/lib/types";

type Coast = { coordinates: [number, number][] };
let coastPromise: Promise<[number, number][]> | null = null;

/** The Caspian ring from Natural Earth 1:10m (the same file the backend's land
 * mask uses, backend/app/data/caspian_coast.json), loaded on first use. */
export function loadCoastline() {
  coastPromise ??= import("@/backend/app/data/caspian_coast.json").then((m) => (m.default as unknown as Coast).coordinates);
  return coastPromise;
}

/** Even-odd point-in-polygon against a [lng, lat] ring. */
export function pointInRing(lat: number, lng: number, ring: [number, number][]) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    if ((yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** GeoJSON ring ([lng, lat]) to Leaflet positions ([lat, lng]). */
export function toLatLngs(ring: number[][]): [number, number][] {
  return ring.map(([lng, lat]) => [lat, lng]);
}

const M_PER_DEG_LAT = 110_574;
const M_PER_DEG_LNG = 111_320;

/** Area of a small polygon (outer ring) on a local equirectangular plane. */
export function polygonAreaM2(geometry: PolygonGeometry) {
  const ring = geometry.coordinates[0];
  if (!ring || ring.length < 4) return 0;
  const lat0 = (ring.reduce((s, p) => s + p[1], 0) / ring.length) * (Math.PI / 180);
  const kx = M_PER_DEG_LNG * Math.cos(lat0);
  let sum = 0;
  for (let i = 0; i < ring.length - 1; i++) {
    sum += ring[i][0] * kx * ring[i + 1][1] * M_PER_DEG_LAT - ring[i + 1][0] * kx * ring[i][1] * M_PER_DEG_LAT;
  }
  return Math.abs(sum) / 2;
}

/** A circle of the incident's reported area, for incidents with no measured outline. */
export function approximateExtent(incident: Pick<Incident, "lat" | "lng" | "areaM2">, segments = 28): [number, number][] {
  const radius = Math.sqrt(Math.max(incident.areaM2, 1) / Math.PI);
  const dLat = radius / M_PER_DEG_LAT;
  const dLng = radius / (M_PER_DEG_LNG * Math.cos((incident.lat * Math.PI) / 180));
  return Array.from({ length: segments }, (_, i) => {
    const a = (i / segments) * Math.PI * 2;
    return [incident.lat + dLat * Math.sin(a), incident.lng + dLng * Math.cos(a)];
  });
}

export function distanceKm(lat1: number, lng1: number, lat2: number, lng2: number) {
  const r = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a = Math.sin(dLat / 2) ** 2 + Math.cos((lat1 * Math.PI) / 180) * Math.cos((lat2 * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * r * Math.asin(Math.sqrt(a));
}

/** Initial bearing from point 1 to point 2, degrees clockwise from north. */
export function bearingDeg(lat1: number, lng1: number, lat2: number, lng2: number) {
  const φ1 = (lat1 * Math.PI) / 180;
  const φ2 = (lat2 * Math.PI) / 180;
  const Δλ = ((lng2 - lng1) * Math.PI) / 180;
  const y = Math.sin(Δλ) * Math.cos(φ2);
  const x = Math.cos(φ1) * Math.sin(φ2) - Math.sin(φ1) * Math.cos(φ2) * Math.cos(Δλ);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

const COMPASS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"];
export const compass = (deg: number) => COMPASS[Math.round(deg / 45) % 8];

/** "0.0012 km²", "0.42 km²", "3.1 km²": slick sizes span four orders of magnitude. */
export function formatKm2(m2: number) {
  if (!Number.isFinite(m2) || m2 <= 0) return "—";
  const km2 = m2 / 1e6;
  const text = km2 >= 1 ? km2.toFixed(1) : km2 >= 0.01 ? km2.toFixed(2) : Number(km2.toPrecision(2)).toString();
  return `${text} km²`;
}
