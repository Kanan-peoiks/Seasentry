// ============================================================
// Synthetic Sentinel-1-style SAR chip for a demo detection.
// SIMULATED IMAGERY: nothing here comes from a satellite.
//
// Seeded by detection.shapeSeed, so the same detection always draws
// the same picture. The slick is the detection's own map outline,
// so the image and the map agree.
//
//   sea clutter   multilook speckle × fine diagonal wind-wave texture,
//                 brighter with wind speed
//   slick         dark, smooth (waves damped), ragged soft edge
//   vessel        very bright hull with thin cross-shaped sidelobes
//   platform      bright point cluster
//   natural seep  thin curved dark filaments, no bright target
//   look-alike    large, diffuse, low-contrast dark patches
// ============================================================

import { rng, type SpillDetection } from "./mockSpills";

export const SAR_SIZE = 512;

export type SarScene = {
  /** Scene width in km (the image is square). */
  extentKm: number;
  kmPerPx: number;
  /** Segmentation mask, 0–1 per pixel: what the model would have outlined. */
  mask: Float32Array;
};

const KM_PER_DEG_LAT = 110.574;

/** Extent of the chip: the slick plus a margin, never under 2.4 km. */
export function sceneExtentKm(d: SpillDetection) {
  return Math.max(2.4, d.lengthKm * (d.kind === "lookalike" ? 1.35 : 1.6));
}

/** Seeded 2-D value noise with a few octaves (fBm), returning roughly -1..1. */
function fbm(seed: number, baseCells: number, octaves: number) {
  const r = rng(seed);
  const SIZE = 256;
  const table = new Float32Array(SIZE * SIZE).map(() => r() * 2 - 1);
  const at = (x: number, y: number) => table[((y & (SIZE - 1)) * SIZE) + (x & (SIZE - 1))];
  const value = (x: number, y: number) => {
    const xi = Math.floor(x), yi = Math.floor(y);
    const fx = x - xi, fy = y - yi;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const a = at(xi, yi), b = at(xi + 1, yi), c = at(xi, yi + 1), d = at(xi + 1, yi + 1);
    return (a + (b - a) * sx) * (1 - sy) + (c + (d - c) * sx) * sy;
  };
  return (u: number, v: number) => {
    let sum = 0, amp = 1, freq = baseCells, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * value(u * freq + o * 17.3, v * freq + o * 31.7);
      norm += amp;
      amp *= 0.5;
      freq *= 2;
    }
    return sum / norm;
  };
}

/** Separable box blur, run three times ≈ Gaussian. In place. */
function blur(src: Float32Array, w: number, h: number, radius: number) {
  if (radius < 1) return;
  const tmp = new Float32Array(src.length);
  const pass = (from: Float32Array, to: Float32Array, horizontal: boolean) => {
    const span = radius * 2 + 1;
    const lines = horizontal ? h : w, len = horizontal ? w : h;
    for (let l = 0; l < lines; l++) {
      const idx = (i: number) => (horizontal ? l * w + i : i * w + l);
      let acc = 0;
      for (let i = -radius; i <= radius; i++) acc += from[idx(Math.min(len - 1, Math.max(0, i)))];
      for (let i = 0; i < len; i++) {
        to[idx(i)] = acc / span;
        acc += from[idx(Math.min(len - 1, i + radius + 1))] - from[idx(Math.max(0, i - radius))];
      }
    }
  };
  for (let k = 0; k < 3; k++) {
    pass(src, tmp, true);
    pass(tmp, src, false);
  }
}

/** Rasterise a polygon (image px) into a 0/1 mask via a 2-D canvas. */
function rasterise(polys: [number, number][][], size: number, stroke?: number) {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const ctx = c.getContext("2d")!;
  ctx.fillStyle = ctx.strokeStyle = "#fff";
  ctx.lineCap = ctx.lineJoin = "round";
  for (const p of polys) {
    ctx.beginPath();
    p.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    if (stroke) { ctx.lineWidth = stroke; ctx.stroke(); } else { ctx.closePath(); ctx.fill(); }
  }
  const data = ctx.getImageData(0, 0, size, size).data;
  const out = new Float32Array(size * size);
  for (let i = 0; i < out.length; i++) out[i] = data[i * 4] / 255;
  return out;
}

/** Renders the chip into `canvas` (SAR_SIZE²) and returns the scene and its mask. */
export function renderSar(canvas: HTMLCanvasElement, d: SpillDetection): SarScene {
  const N = SAR_SIZE;
  canvas.width = canvas.height = N;
  const r = rng(d.shapeSeed ^ 0x9e3779b9);
  const extentKm = sceneExtentKm(d);
  const kmPerPx = extentKm / N;

  // Project lat/lon onto the chip: north up, centred on the detection.
  const kx = 111.32 * Math.cos((d.lat * Math.PI) / 180);
  const toPx = ([lat, lon]: [number, number]): [number, number] => [N / 2 + ((lon - d.lon) * kx) / kmPerPx, N / 2 - ((lat - d.lat) * KM_PER_DEG_LAT) / kmPerPx];
  const outline = d.polygon.map(toPx);
  const [sx, sy] = toPx(d.source);
  const bearing = (d.driftBearingDeg * Math.PI) / 180;
  const dir: [number, number] = [Math.sin(bearing), -Math.cos(bearing)];
  const lenPx = d.lengthKm / kmPerPx;

  // ── Dark-feature footprint (before damping) ──
  let feature: Float32Array;
  if (d.sourceType === "natural_seep" && d.kind === "slick") {
    // Thin curved filaments fanning downwind from the seep vent.
    const strands: [number, number][][] = [];
    const count = 3 + Math.floor(r() * 3);
    for (let s = 0; s < count; s++) {
      const spread = (r() - 0.5) * 0.5;
      const bend = (r() - 0.5) * 0.9;
      const ang = bearing + spread;
      const dx = Math.sin(ang), dy = -Math.cos(ang);
      const px = -dy, py = dx;
      const L = lenPx * (0.6 + r() * 0.5);
      const path: [number, number][] = [];
      for (let i = 0; i <= 30; i++) {
        const t = i / 30;
        const off = bend * L * 0.35 * Math.sin(Math.PI * t * (0.8 + r() * 0.1)) + (r() - 0.5) * 2;
        path.push([sx + dx * L * t + px * off, sy + dy * L * t + py * off]);
      }
      strands.push(path);
    }
    feature = rasterise(strands, N, Math.max(2, Math.min(5, 0.06 / kmPerPx)));
    blur(feature, N, N, 2);
  } else if (d.kind === "lookalike") {
    // A few large, overlapping soft blobs inside and around the outline.
    const c = document.createElement("canvas");
    c.width = c.height = N;
    const ctx = c.getContext("2d")!;
    ctx.fillStyle = "#fff";
    ctx.beginPath();
    outline.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
    ctx.fill();
    for (let i = 0; i < 4; i++) {
      ctx.globalAlpha = 0.5 + r() * 0.4;
      ctx.beginPath();
      ctx.ellipse(N / 2 + (r() - 0.5) * N * 0.5, N / 2 + (r() - 0.5) * N * 0.5, N * (0.08 + r() * 0.12), N * (0.05 + r() * 0.1), r() * Math.PI, 0, Math.PI * 2);
      ctx.fill();
    }
    const data = ctx.getImageData(0, 0, N, N).data;
    feature = new Float32Array(N * N);
    for (let i = 0; i < feature.length; i++) feature[i] = data[i * 4] / 255;
    blur(feature, N, N, 18);
  } else {
    feature = rasterise([outline], N);
    blur(feature, N, N, 4);
  }

  // Ragged edge: perturb the soft footprint with fine noise, then re-threshold softly.
  const edgeNoise = fbm(d.shapeSeed + 11, 22, 5);
  const fineNoise = fbm(d.shapeSeed + 17, 90, 2);
  const thickness = fbm(d.shapeSeed + 29, 10, 3);
  const lowNoise = fbm(d.shapeSeed + 23, 3, 3);
  const mask = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const f = feature[i];
      if (d.kind === "lookalike") { mask[i] = f; continue; }
      if (f <= 0.01) continue;
      // Ragged, feathery edge: coarse lobes plus fine fraying, only near the boundary.
      const v = f + 0.42 * edgeNoise(x / N, y / N) + 0.16 * fineNoise(x / N, y / N);
      const m = Math.min(1, Math.max(0, (v - 0.42) / 0.22));
      // Thicker and thinner oil inside the trail.
      mask[i] = m * (0.82 + 0.18 * thickness(x / N, y / N));
    }
  }

  // ── Sea clutter ──
  const wind = d.windSpeedMs;
  const base = 0.12 + wind * 0.022; // brighter, rougher sea with more wind
  const waveAng = Math.PI / 4 + (r() - 0.5) * 0.5; // diagonal swell
  const wx = Math.cos(waveAng), wy = Math.sin(waveAng);
  const waveLen = 3.2 + r() * 1.4; // px: fine texture
  const wavePhase = fbm(d.shapeSeed + 5, 6, 2);
  const looks = 4;
  const damping = d.kind === "lookalike" ? 0.38 + r() * 0.1 : d.sourceType === "natural_seep" ? 0.62 + 0.15 * d.confidence : 0.78 + 0.12 * d.confidence;

  const img = new Float32Array(N * N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const u = x / N, v = y / N;
      const m = mask[i];
      // Wind-wave texture, damped where the oil (or film) smooths the surface.
      const wave = Math.sin(((x * wx + y * wy) / waveLen) * Math.PI * 2 + 4 * wavePhase(u, v));
      const wave2 = Math.sin(((x * wy - y * wx * 0.3) / (waveLen * 2.7)) * Math.PI * 2);
      const texture = 1 + (0.22 * wave + 0.08 * wave2) * (1 - 0.9 * m);
      const mean = base * (1 + 0.25 * lowNoise(u, v)) * texture * (1 - damping * m);
      // Multilook speckle: mean of `looks` exponentials (gamma distributed).
      let sp = 0;
      for (let l = 0; l < looks; l++) sp -= Math.log(1 - r() * 0.999999);
      img[i] = mean * (sp / looks);
    }
  }

  // ── Bright targets ──
  const addPoint = (cx: number, cy: number, peak: number, radius: number, lobes: number) => {
    const R = Math.ceil(radius * 3);
    for (let y = Math.max(0, Math.floor(cy - R)); y < Math.min(N, cy + R); y++) {
      for (let x = Math.max(0, Math.floor(cx - R)); x < Math.min(N, cx + R); x++) {
        const d2 = ((x - cx) ** 2 + (y - cy) ** 2) / (radius * radius);
        img[y * N + x] += peak * Math.exp(-d2);
      }
    }
    // Sidelobes along range and azimuth (image axes): a thin, decaying cross.
    if (lobes > 0) {
      for (let k = -lobes; k <= lobes; k++) {
        const fall = peak * 0.22 * Math.exp(-Math.abs(k) / (lobes * 0.35)) * (0.7 + 0.3 * Math.abs(Math.sin(k * 1.7)));
        const xh = Math.round(cx + k), yh = Math.round(cy);
        const xv = Math.round(cx), yv = Math.round(cy + k);
        if (xh >= 0 && xh < N && yh >= 0 && yh < N) img[yh * N + xh] += fall;
        if (xv >= 0 && xv < N && yv >= 0 && yv < N) img[yv * N + xv] += fall;
      }
    }
  };

  if (d.kind === "slick" && d.sourceType === "vessel") {
    // Hull just upwind of the trail head, aligned with the trail.
    const hx = sx - dir[0] * 6, hy = sy - dir[1] * 6;
    const hullLen = 7;
    for (let k = -hullLen; k <= hullLen; k += 0.5) addPoint(hx + dir[0] * k, hy + dir[1] * k, 9, 1.3, 0);
    addPoint(hx, hy, 14, 1.6, 70);
  } else if (d.kind === "slick" && d.sourceType === "platform") {
    const n = 3 + Math.floor(r() * 4);
    for (let k = 0; k < n; k++) {
      const a = r() * Math.PI * 2, dist = 2 + r() * 9;
      addPoint(sx - dir[0] * 9 + Math.cos(a) * dist, sy - dir[1] * 9 + Math.sin(a) * dist, 10 + r() * 8, 1.8, k === 0 ? 40 : 14);
    }
  }

  // ── To 8-bit: log (dB-like) stretch ──
  const out = canvas.getContext("2d")!.createImageData(N, N);
  const lo = Math.log10(base * 0.06), hi = Math.log10(base * 3.2);
  for (let i = 0; i < img.length; i++) {
    const db = (Math.log10(Math.max(img[i], 1e-6)) - lo) / (hi - lo);
    const g = Math.round(255 * Math.min(1, Math.max(0, db)));
    out.data[i * 4] = out.data[i * 4 + 1] = out.data[i * 4 + 2] = g;
    out.data[i * 4 + 3] = 255;
  }
  const ctx = canvas.getContext("2d")!;
  ctx.putImageData(out, 0, 0);

  // Burned-in provenance, so a saved or screenshotted chip still says what it is.
  ctx.font = "600 11px ui-monospace, Menlo, Consolas, monospace";
  ctx.textBaseline = "bottom";
  const label = "SIMULATED · DEMO DATA";
  const w = ctx.measureText(label).width;
  ctx.fillStyle = "rgb(0 0 0 / 55%)";
  ctx.fillRect(N - w - 18, N - 24, w + 12, 18);
  ctx.fillStyle = "#FDE68A";
  ctx.fillText(label, N - w - 12, N - 9);

  // The model's mask is smoother than the physical edge, as a segmentation output would be.
  const segmentation = mask.slice();
  blur(segmentation, N, N, 2);
  return { extentKm, kmPerPx, mask: segmentation };
}

/** Paints the segmentation mask as a translucent fill with a crisp outline. */
export function renderMask(canvas: HTMLCanvasElement, mask: Float32Array, color: [number, number, number]) {
  const N = SAR_SIZE;
  canvas.width = canvas.height = N;
  const ctx = canvas.getContext("2d")!;
  const out = ctx.createImageData(N, N);
  for (let y = 0; y < N; y++) {
    for (let x = 0; x < N; x++) {
      const i = y * N + x;
      const on = mask[i] > 0.5;
      if (!on) continue;
      const edge = x === 0 || y === 0 || x === N - 1 || y === N - 1 || mask[i - 1] <= 0.5 || mask[i + 1] <= 0.5 || mask[i - N] <= 0.5 || mask[i + N] <= 0.5;
      out.data[i * 4] = color[0];
      out.data[i * 4 + 1] = color[1];
      out.data[i * 4 + 2] = color[2];
      out.data[i * 4 + 3] = edge ? 255 : 90;
    }
  }
  ctx.putImageData(out, 0, 0);
}

/** A round scale-bar length (km) about a quarter of the chip wide. */
export function scaleBar(kmPerPx: number, widthPx: number) {
  const target = kmPerPx * widthPx * 0.25;
  const steps = [0.1, 0.2, 0.25, 0.5, 1, 2, 2.5, 5, 10, 20];
  const km = steps.reduce((best, s) => (Math.abs(s - target) < Math.abs(best - target) ? s : best), steps[0]);
  return { km, fraction: km / (kmPerPx * widthPx) };
}
