"use client";

import { useState } from "react";
import type { Incident } from "@/lib/types";
import { needsDecision } from "@/lib/incident-metrics";
import { formatKm2, polygonAreaM2 } from "@/lib/geo";
import { formatWorkspaceTime } from "@/lib/workspace-url";
import { useLanguage } from "@/lib/useLanguage";
import RiskBadge from "@/components/ui/RiskBadge";
import StatusBadge from "@/components/ui/StatusBadge";
import DataState from "@/components/ui/DataState";

type Filter = "all" | "review" | "high";
type Sort = "risk" | "time";
const RISK_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;
const isClosed = (i: Incident) => i.status === "resolved" || i.status === "rejected";

export const incidentArea = (i: Incident) => (i.geometry ? polygonAreaM2(i.geometry) : i.areaM2);

type Props = {
  incidents: Incident[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (incident: Incident) => void;
  onHover: (id: string | null) => void;
};

export default function IncidentList({ incidents, loading, error, onRetry, onSelect, onHover }: Props) {
  const { t, lang } = useLanguage();
  const m = t.map;
  const [filter, setFilter] = useState<Filter>("all");
  const [sort, setSort] = useState<Sort>("risk");

  const rows = incidents
    .filter((i) => (filter === "review" ? needsDecision(i) : filter === "high" ? i.risk === "HIGH" && !isClosed(i) : true))
    .sort((a, b) => {
      const byTime = Date.parse(b.timestamp) - Date.parse(a.timestamp);
      if (sort === "time") return byTime;
      // Risk first, open before closed, newest first.
      return Number(isClosed(a)) - Number(isClosed(b)) || RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || byTime;
    });

  return (
    <section className="side-section" aria-labelledby="incident-list-title">
      <header className="side-head">
        <h2 id="incident-list-title">{m.incidents} <span className="side-count">{rows.length}</span></h2>
        <label className="side-select">
          <span className="sr-only">{m.filter}</span>
          <select value={filter} onChange={(e) => setFilter(e.target.value as Filter)}>
            <option value="all">{m.filterAll}</option>
            <option value="review">{m.filterReview}</option>
            <option value="high">{m.filterHigh}</option>
          </select>
        </label>
        <label className="side-select">
          <span className="sr-only">{m.sort}</span>
          <select value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
            <option value="risk">{m.sortRisk}</option>
            <option value="time">{m.sortTime}</option>
          </select>
        </label>
      </header>
      <div className="side-scroll" onMouseLeave={() => onHover(null)}>
        <DataState loading={loading} error={incidents.length ? null : error} onRetry={onRetry}>
          {rows.length === 0 ? <p className="side-empty">{m.none}</p> : (
            <ul className="incident-rows">
              {rows.map((i) => (
                <li key={i.id}>
                  <button
                    type="button"
                    className={`incident-row incident-row--${i.risk.toLowerCase()}${isClosed(i) ? " incident-row--closed" : ""}`}
                    onClick={() => onSelect(i)}
                    onMouseEnter={() => onHover(i.id)}
                    onFocus={() => onHover(i.id)}
                    onBlur={() => onHover(null)}
                  >
                    <span className="incident-row-line">
                      <span className="incident-row-id">{i.displayId}</span>
                      <span className="incident-row-title">{i.title || i.location}</span>
                      <span className="incident-row-num">{formatKm2(incidentArea(i))}</span>
                    </span>
                    <span className="incident-row-line incident-row-meta">
                      <time dateTime={i.timestamp}>{formatWorkspaceTime(i.timestamp, lang)}</time>
                      <RiskBadge risk={i.risk} />
                      <StatusBadge status={i.status} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </DataState>
      </div>
    </section>
  );
}
