// ============================================================
// Demo detections for the /detections view. SIMULATED DATA.
//
// 40 oil-slick detections and 5 look-alikes (low-wind areas and
// biogenic films), clustered around known oil-and-gas areas of the
// Caspian. Everything is generated from one fixed seed, so the set
// is identical on every load; only `detectedAt` follows the clock
// (each record keeps its age, so the data always covers the last 30 days).
//
// Every outline is kept on water: each vertex must fall inside the
// Natural Earth Caspian ring (the backend's land mask) and outside the
// larger offshore islands, at least 0.5 km off the coast (the centre ~1 km).
//
// Regions are geographic names only. No record names an operator or
// company, and a source type is a category, not an attribution.
// ============================================================

import coast from "@/backend/app/data/caspian_coast.json";

export type SourceType = "platform" | "pipeline" | "vessel" | "natural_seep" | "unknown";
export type DetectionStatus = "new" | "verified" | "responding" | "closed" | "rejected";
export type DetectionKind = "slick" | "lookalike";

export type SpillDetection = {
  id: string;
  lat: number;
  lon: number;
  /** ISO time of the (simulated) Sentinel-1 pass. */
  detectedAt: string;
  areaKm2: number;
  lengthKm: number;
  confidence: number;
  sourceType: SourceType;
  windSpeedMs: number;
  status: DetectionStatus;
  region: string;
  /** Seeds the outline and the synthetic SAR image, so both are stable across reloads. */
  shapeSeed: number;
  kind: DetectionKind;
  /** Why a look-alike was rejected. */
  lookalikeReason?: "low_wind" | "biogenic";
  /** Bearing (deg from north) the slick extends towards: downwind / down-current. */
  driftBearingDeg: number;
  /** Upwind end of the trail, where the source would be. [lat, lon] */
  source: [number, number];
  /** Slick outline, [lat, lon] ring (not closed). */
  polygon: [number, number][];
};

export const SOURCE_TYPES: SourceType[] = ["platform", "pipeline", "vessel", "natural_seep", "unknown"];
export const DETECTION_STATUSES: DetectionStatus[] = ["new", "verified", "responding", "closed", "rejected"];

/** Map colours per status (fixed hex: drawn on the dark basemap). */
export const STATUS_COLOR: Record<DetectionStatus, string> = {
  new: "#EF4444",
  verified: "#F59E0B",
  responding: "#22B8CF",
  closed: "#9CA3AF",
  rejected: "#A78BFA",
};

/** Detections at or above this confidence count as high-confidence. */
export const HIGH_CONFIDENCE = 0.85;

// ── Seeded randomness ──────────────────────────────────────────────

/** mulberry32: small, fast, good enough for visuals. Same seed → same sequence. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Rand = () => number;
const between = (r: Rand, lo: number, hi: number) => lo + (hi - lo) * r();
const pick = <T,>(r: Rand, items: readonly T[]) => items[Math.floor(r() * items.length) % items.length];
const round = (v: number, digits: number) => Number(v.toFixed(digits));

// ── Geometry: local km plane around a point ────────────────────────

const KM_PER_DEG_LAT = 110.574;
const kmPerDegLon = (lat: number) => 111.32 * Math.cos((lat * Math.PI) / 180);

function offset(lat: number, lon: number, eastKm: number, northKm: number): [number, number] {
  return [lat + northKm / KM_PER_DEG_LAT, lon + eastKm / kmPerDegLon(lat)];
}

/** Smooth 1-D value noise on [0, 1], periodic-free, from a seeded table. */
function noise1(r: Rand, knots = 9) {
  const table = Array.from({ length: knots + 1 }, () => r() * 2 - 1);
  return (t: number) => {
    const x = Math.min(Math.max(t, 0), 1) * knots;
    const i = Math.min(Math.floor(x), knots - 1);
    const f = x - i;
    const s = f * f * (3 - 2 * f);
    return table[i] * (1 - s) + table[i + 1] * s;
  };
}

type Shape = { ring: [number, number][]; source: [number, number]; lengthKm: number };

/**
 * An irregular elongated trail of exactly `areaKm2`, narrow at the source and
 * widening downwind, with ragged edges. Look-alikes are broad rounded patches;
 * natural seeps are thin and more curved.
 */
export function slickShape(lat: number, lon: number, areaKm2: number, bearingDeg: number, seed: number, style: "slick" | "seep" | "lookalike"): Shape {
  const r = rng(seed);
  const aspect = style === "seep" ? between(r, 10, 16) : style === "lookalike" ? between(r, 1.3, 2.2) : between(r, 4, 9);
  const length = Math.sqrt((areaKm2 * aspect) / 0.55);
  const curve = (style === "seep" ? between(r, 0.12, 0.25) : between(r, 0.02, 0.1)) * (r() < 0.5 ? -1 : 1);
  const wobble = noise1(r, 7);
  const widthNoise = noise1(r, 11);
  const raggedL = noise1(r, 23);
  const raggedR = noise1(r, 23);
  const n = 40;

  const halfWidth = (t: number) => {
    let w = style === "lookalike" ? Math.pow(Math.sin(Math.PI * t), 0.55) : (0.12 + 0.88 * Math.pow(t, 0.75)) * (t > 0.9 ? Math.sqrt((1 - t) / 0.1) : 1);
    if (style === "seep") w = 0.35 + 0.65 * Math.sin(Math.PI * Math.min(1, t * 1.15)) ** 0.5;
    return Math.max(w, 0) * (1 + 0.25 * widthNoise(t));
  };
  const centre = (t: number) => curve * length * 4 * (t * t - t) + 0.04 * length * wobble(t);

  // Along-axis u (km), cross-axis v in units of the (to be scaled) half-width.
  const left: [number, number, number][] = [];
  const right: [number, number, number][] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const w = halfWidth(t);
    const rag = style === "lookalike" ? 0.08 : 0.22;
    left.push([t * length, centre(t), w * (1 + rag * raggedL(t))]);
    right.push([t * length, centre(t), -w * (1 + rag * raggedR(t))]);
  }
  // Area in the (u, v·k) plane is linear in k: solve k so the ring has the requested area.
  const back = [...right].reverse();
  const local = (k: number): [number, number][] => [...left, ...back].map(([u, c, w]) => [u, c + w * k]);
  const area = (pts: [number, number][]) => Math.abs(pts.reduce((s, [x1, y1], i) => { const [x2, y2] = pts[(i + 1) % pts.length]; return s + x1 * y2 - x2 * y1; }, 0)) / 2;
  const k = areaKm2 / area(local(1));
  const pts = local(k);

  // Centre the shape on the point, then rotate the along-axis onto the bearing.
  const b = (bearingDeg * Math.PI) / 180;
  const midU = length / 2;
  const toGeo = (u: number, v: number) => {
    const uu = u - midU;
    return offset(lat, lon, uu * Math.sin(b) + v * Math.cos(b), uu * Math.cos(b) - v * Math.sin(b));
  };
  const ring = pts.map(([u, v]) => toGeo(u, v)).map(([la, lo]) => [round(la, 5), round(lo, 5)] as [number, number]);
  const source = toGeo(0, centre(0));
  return { ring, source: [round(source[0], 5), round(source[1], 5)], lengthKm: length };
}

// ── Water mask ─────────────────────────────────────────────────────

const RING = (coast as unknown as { coordinates: [number, number][] }).coordinates;

function inRing(lat: number, lon: number) {
  let inside = false;
  for (let i = 0, j = RING.length - 1; i < RING.length; j = i++) {
    const [xi, yi] = RING[i];
    const [xj, yj] = RING[j];
    if ((yi > lat) !== (yj > lat) && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Offshore islands the coastline ring does not cut out: [lat, lon, radius km], generous. */
const ISLANDS: [number, number, number][] = [
  [40.32, 50.61, 3.2], // Chilov
  [40.46, 50.32, 5.5], // Pirallahi
  [40.29, 49.94, 1.8], // Boyuk Zira
  [40.33, 49.88, 1.2], // Dash Zira
  [40.03, 49.63, 3.5], // Bulla
  [40.08, 49.58, 2.5], // Duvanny
  [39.97, 49.47, 2.5], // Sangi-Mugan
  [38.85, 53.05, 6], // Ogurja Ada
  [44.88, 50.27, 5], // Kulaly
];

type Segment = [number, number, number, number];

/** Coast segments with an end within `radiusKm` of a point: distance checks then only scan these. */
function coastNear(lat: number, lon: number, radiusKm: number): Segment[] {
  const out: Segment[] = [];
  const near = ([x, y]: [number, number]) => Math.hypot((y - lat) * KM_PER_DEG_LAT, (x - lon) * kmPerDegLon(lat)) < radiusKm;
  for (let i = 0, j = RING.length - 1; i < RING.length; j = i++) {
    if (near(RING[i]) || near(RING[j])) out.push([RING[j][0], RING[j][1], RING[i][0], RING[i][1]]);
  }
  return out;
}

function minCoastKm(lat: number, lon: number, segments: Segment[]) {
  const kx = kmPerDegLon(lat);
  let best = Infinity;
  for (const [x1, y1, x2, y2] of segments) {
    const ax = (x1 - lon) * kx, ay = (y1 - lat) * KM_PER_DEG_LAT;
    const bx = (x2 - lon) * kx, by = (y2 - lat) * KM_PER_DEG_LAT;
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy || 1;
    const t = Math.max(0, Math.min(1, -(ax * dx + ay * dy) / len2));
    best = Math.min(best, Math.hypot(ax + t * dx, ay + t * dy));
  }
  return best;
}

const onIsland = (lat: number, lon: number) => ISLANDS.some(([la, lo, rad]) => Math.hypot((lat - la) * KM_PER_DEG_LAT, (lon - lo) * kmPerDegLon(lat)) < rad);
export const isWater = (lat: number, lon: number) => inRing(lat, lon) && !onIsland(lat, lon);

// ── Clusters ───────────────────────────────────────────────────────

type Cluster = { region: string; lat: number; lon: number; count: number; sources: SourceType[] };

/** Source categories are what a detection near that kind of infrastructure is typically attributed to — never an operator. */
const CLUSTERS: Cluster[] = [
  { region: "Neft Daslari (Oil Rocks)", lat: 40.24, lon: 50.85, count: 10, sources: ["platform", "platform", "platform", "pipeline", "vessel", "unknown"] },
  { region: "Pirallahi / Chilov", lat: 40.4, lon: 50.6, count: 6, sources: ["platform", "pipeline", "pipeline", "vessel", "unknown"] },
  { region: "Baku Bay", lat: 40.32, lon: 49.92, count: 3, sources: ["vessel", "vessel", "unknown"] },
  { region: "Offshore Sangachal", lat: 40.1, lon: 49.6, count: 3, sources: ["pipeline", "vessel", "unknown"] },
  { region: "ACG field area", lat: 40.03, lon: 51.2, count: 4, sources: ["platform", "platform", "pipeline", "vessel"] },
  { region: "Shah Deniz area", lat: 39.85, lon: 50.45, count: 2, sources: ["platform", "pipeline"] },
  { region: "South Caspian natural seeps", lat: 38.2, lon: 50.6, count: 4, sources: ["natural_seep"] },
  { region: "Offshore Anzali", lat: 37.65, lon: 49.55, count: 2, sources: ["vessel", "unknown"] },
  { region: "Offshore Cheleken", lat: 39.45, lon: 52.7, count: 2, sources: ["natural_seep", "platform"] },
  { region: "Offshore Aktau", lat: 43.55, lon: 50.9, count: 2, sources: ["vessel", "unknown"] },
  { region: "Offshore Makhachkala", lat: 43.0, lon: 47.85, count: 2, sources: ["vessel", "vessel", "unknown"] },
];

/** Open-water anchors for the five look-alikes. */
const LOOKALIKES: { region: string; lat: number; lon: number; reason: "low_wind" | "biogenic" }[] = [
  { region: "Middle Caspian, open water", lat: 41.6, lon: 50.9, reason: "low_wind" },
  { region: "Middle Caspian, open water", lat: 42.4, lon: 49.6, reason: "biogenic" },
  { region: "South Caspian, open water", lat: 39.1, lon: 51.4, reason: "low_wind" },
  { region: "South Caspian, open water", lat: 38.0, lon: 51.9, reason: "biogenic" },
  { region: "Middle Caspian, open water", lat: 41.1, lon: 52.2, reason: "low_wind" },
];

export const REGIONS = [...CLUSTERS.map((c) => c.region), ...Array.from(new Set(LOOKALIKES.map((l) => l.region)))];

// ── Generation ─────────────────────────────────────────────────────

const MASTER_SEED = 0x5ea5e7;
const HOUR_MS = 3_600_000;

/** Mostly small slicks, a long tail up to 25 km². */
const slickArea = (r: Rand) => round(Math.min(25, 0.05 * Math.pow(500, Math.pow(r(), 2.4))), 3);

/** The Natural Earth line is coarser than the basemap: keep every vertex this far off it. */
const VERTEX_COAST_KM = 0.5;

function place(r: Rand, lat0: number, lon0: number, maxKm: number, area: number, style: "slick" | "seep" | "lookalike") {
  const coastSegments = coastNear(lat0, lon0, maxKm + 30);
  for (let attempt = 0; attempt < 400; attempt++) {
    // Shrink the search radius if the area around the centre is tight (bays, near islands).
    const reach = maxKm * (attempt < 200 ? 1 : 0.6);
    const dist = reach * Math.sqrt(r());
    const ang = r() * Math.PI * 2;
    const [lat, lon] = offset(lat0, lon0, dist * Math.cos(ang), dist * Math.sin(ang));
    const bearing = Math.round(between(r, 0, 360));
    const seed = Math.floor(r() * 2 ** 31);
    if (!isWater(lat, lon) || minCoastKm(lat, lon, coastSegments) < 1.2) continue;
    const shape = slickShape(lat, lon, area, bearing, seed, style);
    if (shape.ring.every(([la, lo]) => isWater(la, lo) && minCoastKm(la, lo, coastSegments) >= VERTEX_COAST_KM)) return { lat, lon, bearing, seed, shape };
  }
  throw new Error(`mockSpills: no water placement near ${lat0}, ${lon0}`);
}

function generate(): SpillDetection[] {
  const r = rng(MASTER_SEED);
  // Anchor ages to the start of the current hour so server and client agree.
  const now = Math.floor(Date.now() / HOUR_MS) * HOUR_MS;
  const out: Omit<SpillDetection, "id">[] = [];

  for (const c of CLUSTERS) {
    for (let i = 0; i < c.count; i++) {
      const sourceType = pick(r, c.sources);
      const style = sourceType === "natural_seep" ? "seep" : "slick";
      const area = sourceType === "natural_seep" ? round(between(r, 0.05, 1.6), 3) : slickArea(r);
      const { lat, lon, bearing, seed, shape } = place(r, c.lat, c.lon, 10, area, style);
      const ageHours = Math.floor(between(r, 2, 30 * 24 - 2));
      // Newer detections are more likely still open; older ones more likely closed.
      const age = ageHours / (30 * 24);
      const roll = r();
      const status: DetectionStatus = age < 0.12 ? (roll < 0.75 ? "new" : "verified") : age < 0.45 ? (roll < 0.25 ? "new" : roll < 0.65 ? "verified" : "responding") : roll < 0.2 ? "verified" : roll < 0.45 ? "responding" : "closed";
      out.push({
        lat: round(lat, 5), lon: round(lon, 5), detectedAt: new Date(now - ageHours * HOUR_MS).toISOString(),
        areaKm2: area, lengthKm: round(shape.lengthKm, 2), confidence: round(between(r, 0.6, 0.98), 2), sourceType,
        windSpeedMs: round(between(r, 3, 10), 1), status, region: c.region, shapeSeed: seed, kind: "slick",
        driftBearingDeg: bearing, source: shape.source, polygon: shape.ring,
      });
    }
  }

  for (const l of LOOKALIKES) {
    const area = round(between(r, 6, 22), 2);
    const { lat, lon, bearing, seed, shape } = place(r, l.lat, l.lon, 15, area, "lookalike");
    out.push({
      lat: round(lat, 5), lon: round(lon, 5), detectedAt: new Date(now - Math.floor(between(r, 6, 700)) * HOUR_MS).toISOString(),
      areaKm2: area, lengthKm: round(shape.lengthKm, 2), confidence: round(between(r, 0.55, 0.68), 2), sourceType: "unknown",
      windSpeedMs: round(l.reason === "low_wind" ? between(r, 2, 2.9) : between(r, 2.5, 4.5), 1), status: "rejected", region: l.region,
      shapeSeed: seed, kind: "lookalike", lookalikeReason: l.reason, driftBearingDeg: bearing, source: shape.source, polygon: shape.ring,
    });
  }

  // IDs follow detection time, oldest first, like a pass log.
  return out
    .sort((a, b) => Date.parse(a.detectedAt) - Date.parse(b.detectedAt))
    .map((d, i) => ({ id: `DET-${String(i + 1).padStart(3, "0")}`, ...d }));
}

export const MOCK_SPILLS: SpillDetection[] = generate();
