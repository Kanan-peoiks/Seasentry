"use client";

import { RefreshCw } from "lucide-react";
import type { Incident } from "@/lib/types";
import { needsDecision } from "@/lib/incident-metrics";
import { formatWorkspaceTime } from "@/lib/workspace-url";
import { useLanguage } from "@/lib/useLanguage";

const isOpen = (i: Incident) => i.status !== "resolved" && i.status !== "rejected";

type Props = { incidents: Incident[]; loading: boolean; lastUpdated: string | null; refreshing: boolean; onRefresh: () => void };

export default function StatusRow({ incidents, loading, lastUpdated, refreshing, onRefresh }: Props) {
  const { t, lang } = useLanguage();
  const m = t.map;
  const open = incidents.filter(isOpen);
  const high = open.filter((i) => i.risk === "HIGH").length;
  const items: [string, number, string?][] = [
    [m.open, open.length],
    [m.highRisk, high, high > 0 ? "status-stat--alert" : undefined],
    [m.awaiting, incidents.filter(needsDecision).length],
    [m.cleaning, incidents.filter((i) => i.status === "cleaning").length],
  ];
  return (
    <div className="status-row">
      <dl className="status-stats">
        {items.map(([label, value, cls]) => (
          <div key={label} className={`status-stat ${cls ?? ""}`}>
            <dt>{label}</dt>
            <dd>{loading ? "—" : value}</dd>
          </div>
        ))}
      </dl>
      <div className="status-updated">
        {lastUpdated && <span>{m.updated} <time dateTime={lastUpdated}>{formatWorkspaceTime(lastUpdated, lang).split(", ").pop()}</time></span>}
        <button type="button" className="icon-plain" onClick={onRefresh} disabled={refreshing} aria-label={m.refresh} title={m.refresh}>
          <RefreshCw size={14} className={refreshing ? "spinner" : undefined} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
}
