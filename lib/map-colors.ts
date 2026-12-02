// ============================================================
// One colour scale for risk and status, used by the map (fixed hex,
// it draws on the dark basemap) and mirrored by the CSS tokens
// --risk-* in app/ops.css for badges and KPIs.
// Change a value here and there together.
// ============================================================

import type { RiskLevel } from "@/lib/types";

/** Warm hues carry risk. */
export const RISK_COLOR: Record<RiskLevel, string> = { HIGH: "#DC2626", MEDIUM: "#D97706", LOW: "#CA8A04" };
/** Resolved and rejected incidents: a hollow grey marker. */
export const CLOSED_FILL = "#6B7280";
