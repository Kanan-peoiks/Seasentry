"use client";

type Props = {
  label: string;
  value: string | number;
  hint?: string;
  /** Colours the figure with a contrast-safe text tone: alert (red), warn (amber) or ok (green). */
  tone?: "alert" | "warn" | "ok";
  /** Shown in a small tinted chip next to the label, like the dashboard KPI tiles. */
  icon?: React.ReactNode;
};

export default function StatCard({ label, value, hint, tone, icon }: Props) {
  return (
    <div className={`stat-card${tone ? ` stat-card--${tone}` : ""}`}>
      <div className="stat-card-top">
        {icon && <span className="stat-card-icon" aria-hidden="true">{icon}</span>}
        <span className="stat-card-label">{label}</span>
      </div>
      <div className="stat-card-value">{value}</div>
      {hint && <div className="stat-card-hint">{hint}</div>}
    </div>
  );
}
