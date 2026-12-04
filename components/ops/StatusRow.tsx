"use client";

import { useEffect, useRef, useState } from "react";
import { AlertTriangle, Droplets, Layers3, RefreshCw, ShieldQuestion } from "lucide-react";
import type { Incident } from "@/lib/types";
import { needsDecision } from "@/lib/incident-metrics";
import { formatWorkspaceTime } from "@/lib/workspace-url";
import { useLanguage } from "@/lib/useLanguage";

const isOpen = (i: Incident) => i.status !== "resolved" && i.status !== "rejected";

export type ListFilter = "all" | "review" | "high" | "cleaning";

/** Counts up from the previous value; jumps straight there when motion is reduced. */
function useCountUp(target: number) {
  const [value, setValue] = useState(target);
  const from = useRef(target);
  useEffect(() => {
    const start = from.current;
    from.current = target;
    if (start === target || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setValue(target);
      return;
    }
    let frame = 0;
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

function Kpi({ label, hint, value, loading, icon: Icon, tone, active, onClick, index }: {
  label: string; hint: string; value: number; loading: boolean; icon: React.ElementType; tone?: "alert"; active: boolean; onClick: () => void; index: number;
}) {
  const shown = useCountUp(loading ? 0 : value);
  return (
    <button type="button" className={`kpi${tone ? ` kpi--${tone}` : ""}`} aria-pressed={active} onClick={onClick} style={{ "--i": index } as React.CSSProperties}>
      <span className="kpi-icon"><Icon size={16} strokeWidth={1.8} aria-hidden="true" /></span>
      <span className="kpi-text">
        <span className="kpi-label">{label}</span>
        <span className="kpi-hint">{hint}</span>
      </span>
      <strong className="kpi-value">{loading ? "—" : shown}</strong>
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
  const open = incidents.filter(isOpen);
  const high = open.filter((i) => i.risk === "HIGH").length;
  const items: { id: ListFilter; label: string; hint: string; value: number; icon: React.ElementType; tone?: "alert" }[] = [
    { id: "all", label: m.open, hint: az ? "Bütün aktiv hadisələr" : "All active incidents", value: open.length, icon: Layers3 },
    { id: "high", label: m.highRisk, hint: az ? "İlk bunlara bax" : "Look at these first", value: high, icon: AlertTriangle, tone: high > 0 ? "alert" : undefined },
    { id: "review", label: m.awaiting, hint: az ? "Mütəxəssis qərarı gözləyir" : "Need a specialist decision", value: incidents.filter(needsDecision).length, icon: ShieldQuestion },
    { id: "cleaning", label: m.cleaning, hint: az ? "Sahədə təmizləmə gedir" : "Cleanup under way", value: incidents.filter((i) => i.status === "cleaning").length, icon: Droplets },
  ];
  return (
    <div className="status-row">
      <div className="kpis" role="group" aria-label={az ? "Xülasə və filtr" : "Summary and filter"}>
        {items.map((item, index) => (
          <Kpi key={item.id} {...item} index={index} loading={loading} active={filter === item.id} onClick={() => onFilter(filter === item.id && item.id !== "all" ? "all" : item.id)} />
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
