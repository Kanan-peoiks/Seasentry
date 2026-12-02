"use client";

import {
  ResponsiveContainer,
  ComposedChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  BarChart,
  Bar,
} from "recharts";
import type { ProjectionPoint, ResponseOption } from "@/lib/spill-physics";
import { useLanguage } from "@/lib/useLanguage";

// Hex values mirror the app's CSS custom properties (app/globals.css) —
// hardcoded because SVG chart libraries need literal color strings.
const COLOR_ACCENT = "#087F7A";
const COLOR_HIGH = "#C44543";
const COLOR_LOW = "#237F9C";
const COLOR_TEXT_SECONDARY = "#526778";
const COLOR_GRID = "#D6E2E8";

const tooltipStyle = {
  background: "var(--bg-elevated)",
  border: "1px solid var(--glass-border)",
  borderRadius: 8,
  fontSize: 12,
};

// ------------------------------------------------------------------
// Detector measurements: three features the detector computed from the
// radar tile, plus its overall score. Plain rows, no animation.
// ------------------------------------------------------------------

function MeasureRow({ label, value, strong = false }: { label: string; value: number; strong?: boolean }) {
  return (
    <div style={{ display: "grid", gridTemplateColumns: "minmax(0, 1fr) 48px", alignItems: "center", gap: "4px 12px", padding: "8px 0", borderBottom: "1px solid var(--glass-border)" }}>
      <span style={{ fontSize: 13, fontWeight: strong ? 600 : 400, color: strong ? "var(--text-primary)" : "var(--text-secondary)" }}>{label}</span>
      <span style={{ fontSize: 13, fontWeight: 600, textAlign: "right", fontVariantNumeric: "tabular-nums" }}>{value}%</span>
      <span aria-hidden="true" style={{ gridColumn: "1 / -1", height: 3, borderRadius: 2, background: "var(--glass-border)", overflow: "hidden" }}>
        <span style={{ display: "block", height: "100%", width: `${Math.max(0, Math.min(100, value))}%`, background: strong ? "var(--text-primary)" : "var(--text-tertiary)" }} />
      </span>
    </div>
  );
}

export function ConfidenceGauges({
  texture,
  edge,
  contrast,
  composite,
}: {
  texture: number;
  edge: number;
  contrast: number;
  /** The real detection confidence (incident.aiProbability), shown as the
   * overall score — not recomputed from the three measurements above, so it
   * always matches the confidence shown elsewhere on this incident. */
  composite: number;
}) {
  const { t } = useLanguage();
  const recommendation =
    composite >= 80
      ? t.charts.recommendationStrong
      : composite >= 60
      ? t.charts.recommendationModerate
      : t.charts.recommendationWeak;

  return (
    <div>
      <MeasureRow label={t.charts.gaugeTexture} value={texture} />
      <MeasureRow label={t.charts.gaugeEdge} value={edge} />
      <MeasureRow label={t.charts.gaugeContrast} value={contrast} />
      <MeasureRow label={t.charts.composite} value={composite} strong />
      <p style={{ marginTop: 12, fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.5 }}>{recommendation}</p>
    </div>
  );
}

// ------------------------------------------------------------------
// Spill projection — historical growth + two forward branches.
// ------------------------------------------------------------------

export function SpillProjectionChart({ series }: { series: ProjectionPoint[] }) {
  const { t } = useLanguage();
  return (
    <ResponsiveContainer width="100%" height={220}>
      <ComposedChart data={series} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={COLOR_GRID} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="label" tick={{ fontSize: 11, fill: COLOR_TEXT_SECONDARY }} axisLine={{ stroke: COLOR_GRID }} tickLine={false} />
        <YAxis
          tick={{ fontSize: 11, fill: COLOR_TEXT_SECONDARY }}
          axisLine={false}
          tickLine={false}
          width={72}
          tickFormatter={(v) => `${v} m²`}
        />
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Line type="monotone" dataKey="historical" name={t.charts.observed} stroke={COLOR_TEXT_SECONDARY} strokeWidth={2.5} dot={{ r: 3 }} connectNulls={false} />
        <Line type="monotone" dataKey="untouched" name={t.charts.ifUntouched} stroke={COLOR_HIGH} strokeWidth={2.5} strokeDasharray="6 4" dot={{ r: 3 }} connectNulls={false} />
        <Line type="monotone" dataKey="responded" name={t.charts.ifResponseNow} stroke={COLOR_ACCENT} strokeWidth={2.5} strokeDasharray="6 4" dot={{ r: 3 }} connectNulls={false} />
      </ComposedChart>
    </ResponsiveContainer>
  );
}
// ------------------------------------------------------------------
// Response options — recommended strategies by time and cost.
// ------------------------------------------------------------------

export function ResponseOptionsBar({ data }: { data: ResponseOption[] }) {
  const { t } = useLanguage();
  return (
    <ResponsiveContainer width="100%" height={200}>
      <BarChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={COLOR_GRID} strokeDasharray="3 3" vertical={false} />
        <XAxis dataKey="name" tick={{ fontSize: 10, fill: COLOR_TEXT_SECONDARY }} axisLine={{ stroke: COLOR_GRID }} tickLine={false} interval={0} />
        <YAxis yAxisId="hours" tick={{ fontSize: 11, fill: COLOR_TEXT_SECONDARY }} axisLine={false} tickLine={false} width={44} tickFormatter={(v) => `${v}h`} />
        <YAxis yAxisId="cost" orientation="right" tick={{ fontSize: 11, fill: COLOR_TEXT_SECONDARY }} axisLine={false} tickLine={false} width={64} tickFormatter={(v) => `$${v}`} />
        <Tooltip contentStyle={tooltipStyle} />
        <Legend wrapperStyle={{ fontSize: 11 }} />
        <Bar yAxisId="hours" dataKey="hours" name={t.charts.timeToContain} fill={COLOR_LOW} radius={[4, 4, 0, 0]} />
        <Bar yAxisId="cost" dataKey="costUsd" name={t.charts.cost} fill={COLOR_ACCENT} radius={[4, 4, 0, 0]} />
      </BarChart>
    </ResponsiveContainer>
  );
}
