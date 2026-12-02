"use client";

type Props = {
  label: string;
  value: string | number;
  hint?: string;
  /** Any CSS color; used for the value of a highlighted figure (e.g. high risk). */
  accent?: string;
  /** Accepted for compatibility; stat cards no longer draw an icon chip. */
  icon?: React.ReactNode;
};

export default function StatCard({ label, value, hint, accent }: Props) {
  return (
    <div className="stat-card" style={accent ? ({ "--stat-accent": accent } as React.CSSProperties) : undefined}>
      <div className="stat-card-top">
        <span className="stat-card-label">{label}</span>
      </div>
      <div className="stat-card-value">{value}</div>
      {hint && <div className="stat-card-hint">{hint}</div>}
    </div>
  );
}
