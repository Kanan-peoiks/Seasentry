"use client";

import { RISK_COLOR } from "@/lib/map-colors";
import type { RiskLevel } from "@/lib/types";
import { useLanguage } from "@/lib/useLanguage";

/** Three lines: risk colours, slick shapes, context symbols. */
export default function MapLegend() {
  const { t } = useLanguage();
  const m = t.map;
  const risks: RiskLevel[] = ["HIGH", "MEDIUM", "LOW"];
  return (
    <ul className="map-legend" aria-label={t.ops.legend}>
      <li>{risks.map((r) => <span key={r}><i className="lg-swatch" style={{ background: RISK_COLOR[r] }} />{t.risk[r]}</span>)}</li>
      <li><span><i className="lg-shape" />{m.legendOutline}</span><span><i className="lg-shape lg-shape--approx" />{m.legendApprox}</span><span><i className="lg-closed" />{m.legendClosed}</span></li>
      <li><span><i className="map-platform map-platform--platform" />{m.legendPlatform}</span><span><i className="lg-wind" />{m.legendWind}</span></li>
    </ul>
  );
}
