// ============================================================
// Static map context: offshore infrastructure, indicative pipeline
// routes and indicative sector lines. Positions are approximate,
// from public sources, and every layer that uses them says so.
// They are context for "possible source" reasoning, never evidence.
// ============================================================

export type Platform = { id: string; name: string; kind: "platform" | "terminal"; lat: number; lng: number };

export const PLATFORMS: Platform[] = [
  { id: "neft-daslari", name: "Neft Daşları", kind: "platform", lat: 40.235, lng: 50.86 },
  { id: "gunashli", name: "Gunashli (shallow water)", kind: "platform", lat: 40.06, lng: 51.02 },
  { id: "acg", name: "ACG (Azeri–Chirag–Deepwater Gunashli)", kind: "platform", lat: 40.08, lng: 51.25 },
  { id: "shah-deniz", name: "Shah Deniz Alpha", kind: "platform", lat: 39.958, lng: 50.163 },
  { id: "sangachal", name: "Sangachal terminal", kind: "terminal", lat: 40.185, lng: 49.475 },
];

/** Indicative routes only ([lat, lng]); the real subsea routes are not public at this precision. */
export const PIPELINES: { id: string; name: string; path: [number, number][] }[] = [
  { id: "acg-sangachal", name: "ACG – Sangachal (oil, indicative)", path: [[40.08, 51.25], [40.02, 50.7], [40.0, 50.2], [40.12, 49.75], [40.185, 49.475]] },
  { id: "sd-sangachal", name: "Shah Deniz – Sangachal (gas, indicative)", path: [[39.958, 50.163], [40.05, 49.8], [40.185, 49.475]] },
];

/** Indicative median-line sector boundaries ([lat, lng]); Caspian delimitation is partly unresolved. */
export const SECTOR_LINES: { id: string; name: string; path: [number, number][] }[] = [
  { id: "az-ru", name: "Azerbaijan – Russia", path: [[41.85, 48.58], [41.95, 49.6], [42.05, 50.9]] },
  { id: "az-kz", name: "Azerbaijan – Kazakhstan", path: [[42.05, 50.9], [41.9, 51.35]] },
  { id: "az-tm", name: "Azerbaijan – Turkmenistan", path: [[41.9, 51.35], [41.0, 51.55], [40.2, 51.75], [39.3, 51.6], [38.85, 51.4]] },
  { id: "az-ir", name: "Azerbaijan – Iran", path: [[38.43, 48.88], [38.55, 49.6], [38.7, 50.5], [38.85, 51.4]] },
];

/** Points for the wind-arrow layer: a coarse grid over the western and central Caspian. */
export const WIND_GRID: [number, number][] = (() => {
  const out: [number, number][] = [];
  for (let lat = 37.5; lat <= 46.5; lat += 1) for (let lng = 47.5; lng <= 54; lng += 1) out.push([lat, lng]);
  return out;
})();
