"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Droplets, Layers3, RefreshCw, ShieldQuestion } from "lucide-react";
import type { Incident } from "@/lib/types";
import { needsDecision } from "@/lib/incident-metrics";
import { formatWorkspaceTime } from "@/lib/workspace-url";
import { useLanguage } from "@/lib/useLanguage";

const isOpen = (i: Incident) => i.status !== "resolved" && i.status !== "rejected";

export type ListFilter = "all" | "open" | "review" | "high" | "cleaning";

/** One definition of each queue filter, shared by the KPI tiles and the list chips so their counts always agree. */
export function matchesFilter(i: Incident, filter: ListFilter) {
  switch (filter) {
    case "open": return isOpen(i);
    case "review": return needsDecision(i);
    case "high": return i.risk === "HIGH" && isOpen(i);
    case "cleaning": return i.status === "cleaning";
    default: return true;
  }
}

/** Counts up from the previous value; jumps straight there when motion is reduced. */
function useCountUp(target: number) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    from.current = target;
    let frame = 0;
    if (start === target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      frame = requestAnimationFrame(() => setValue(target));
      return () => cancelAnimationFrame(frame);
    }
    const t0 = performance.now();
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / 700);
      setValue(Math.round(start + (target - start) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [target]);
  return value;
}

function Kpi({ id, label, hint, value, loading, icon: Icon, tone, active, onClick, index }: {
  id: ListFilter; label: string; hint: string; value: number; loading: boolean; icon: React.ElementType; tone?: "alert"; active: boolean; onClick: () => void; index: number;
}) {
  const shown = useCountUp(loading ? 0 : value);
  return (
    <button
      type="button"
      className={`kpi${tone ? ` kpi--${tone}` : ""}`}
      aria-pressed={active}
      aria-describedby={`kpi-hint-${id}`}
      onClick={onClick}
      data-kpi={id}
      style={{ "--i": index } as React.CSSProperties}
    >
      <span className="kpi-icon" aria-hidden="true"><Icon size={16} strokeWidth={1.8} /></span>
      <span className="kpi-text">
        <span className="kpi-label">{label}</span>
        <span className="kpi-hint" id={`kpi-hint-${id}`}>{hint}</span>
      </span>
      {/* The final value is what assistive tech reads; the count-up is visual only. */}
      <strong className="kpi-value"><span aria-hidden="true">{loading ? "—" : shown}</span><span className="sr-only">{loading ? "…" : value}</span></strong>
    </button>
  );
}

type Props = {
  incidents: Incident[];
  loading: boolean;
  lastUpdated: string | null;
  refreshing: boolean;
  onRefresh: () => void;
  filter: ListFilter;
  onFilter: (filter: ListFilter) => void;
};

export default function StatusRow({ incidents, loading, lastUpdated, refreshing, onRefresh, filter, onFilter }: Props) {
  const { t, lang } = useLanguage();
  const m = t.map;
  const az = lang === "az";
  const count = (f: ListFilter) => incidents.filter((i) => matchesFilter(i, f)).length;
  const high = count("high");
  const items: { id: ListFilter; label: string; hint: string; value: number; icon: React.ElementType; tone?: "alert" }[] = [
    { id: "open", label: m.open, hint: az ? "Bütün aktiv hadisələr" : "All active incidents", value: count("open"), icon: Layers3 },
    { id: "high", label: m.highRisk, hint: az ? "İlk bunlara bax" : "Look at these first", value: high, icon: AlertTriangle, tone: high > 0 ? "alert" : undefined },
    { id: "review", label: m.awaiting, hint: az ? "Mütəxəssis qərarı gözləyir" : "Need a specialist decision", value: count("review"), icon: ShieldQuestion },
    { id: "cleaning", label: m.cleaning, hint: az ? "Sahədə təmizləmə gedir" : "Cleanup under way", value: count("cleaning"), icon: Droplets },
  ];
  return (
    <div className="status-row">
      <div className="kpis" role="group" aria-label={az ? "Xülasə — süzmək üçün seçin" : "Summary — select to filter the queue"}>
        {items.map((item, index) => (
          <Kpi key={item.id} {...item} index={index} loading={loading} active={filter === item.id} onClick={() => onFilter(filter === item.id ? "all" : item.id)} />
        ))}
      </div>
      <div className="status-updated">
        <span className="live-dot" aria-hidden="true" />
        {lastUpdated && <span>{m.updated} <time dateTime={lastUpdated}>{formatWorkspaceTime(lastUpdated, lang).split(", ").pop()}</time></span>}
        <button type="button" className="icon-plain" onClick={onRefresh} disabled={refreshing} aria-label={m.refresh} title={m.refresh}>
          <RefreshCw size={14} className={refreshing ? "spinner" : undefined} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
