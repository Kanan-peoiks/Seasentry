"use client";

import { useState } from "react";
import { ArrowDownWideNarrow, ChevronRight, Clock3, MapPin, SearchX } from "lucide-react";
import type { Incident } from "@/lib/types";
import { needsDecision } from "@/lib/incident-metrics";
import { formatKm2, polygonAreaM2 } from "@/lib/geo";
import { formatWorkspaceTime } from "@/lib/workspace-url";
import { useLanguage } from "@/lib/useLanguage";
import RiskBadge from "@/components/ui/RiskBadge";
import StatusBadge from "@/components/ui/StatusBadge";
import DataState from "@/components/ui/DataState";
import type { ListFilter } from "@/components/ops/StatusRow";

type Sort = "risk" | "time";
const RISK_ORDER = { HIGH: 0, MEDIUM: 1, LOW: 2 } as const;
const isClosed = (i: Incident) => i.status === "resolved" || i.status === "rejected";

export const incidentArea = (i: Incident) => (i.geometry ? polygonAreaM2(i.geometry) : i.areaM2);

/** Scan-created titles look like "40.03°, 48.21° — Detected Anomaly": lead with the words, keep the coordinates as a sub-line. */
export function incidentHeading(i: Incident) {
  const raw = (i.title || i.location || "").trim();
  const match = raw.match(/^(-?\d[\d.,°\s-]*?)\s+[—–-]\s+(.+)$/);
  if (match) return { title: match[2], place: match[1].trim() };
  return { title: raw, place: `${i.lat.toFixed(3)}°, ${i.lng.toFixed(3)}°` };
}

function relative(iso: string, lang: "en" | "az") {
  const diff = Date.now() - Date.parse(iso);
  if (!Number.isFinite(diff)) return "";
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const min = Math.round(diff / 60_000);
  if (min < 60) return rtf.format(-min, "minute");
  const h = Math.round(min / 60);
  if (h < 48) return rtf.format(-h, "hour");
  const d = Math.round(h / 24);
  if (d < 45) return rtf.format(-d, "day");
  return rtf.format(-Math.round(d / 30), "month");
}

type Props = {
  incidents: Incident[];
  loading: boolean;
  error: string | null;
  onRetry: () => void;
  onSelect: (incident: Incident) => void;
  onHover: (id: string | null) => void;
  filter: ListFilter;
  onFilter: (filter: ListFilter) => void;
};

export default function IncidentList({ incidents, loading, error, onRetry, onSelect, onHover, filter, onFilter }: Props) {
  const { t, lang } = useLanguage();
  const m = t.map;
  const az = lang === "az";
  const [sort, setSort] = useState<Sort>("risk");

  const matches = (i: Incident, f: ListFilter) =>
    f === "review" ? needsDecision(i) : f === "high" ? i.risk === "HIGH" && !isClosed(i) : f === "cleaning" ? i.status === "cleaning" : true;

  const rows = incidents
    .filter((i) => matches(i, filter))
    .sort((a, b) => {
      const byTime = Date.parse(b.timestamp) - Date.parse(a.timestamp);
      if (sort === "time") return byTime;
      // Risk first, open before closed, newest first.
      return Number(isClosed(a)) - Number(isClosed(b)) || RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || byTime;
    });

  const chips: [ListFilter, string][] = [["all", m.filterAll], ["high", m.filterHigh], ["review", m.filterReview], ["cleaning", m.cleaning]];

  return (
    <section className="side-section" aria-labelledby="incident-list-title">
      <header className="side-head">
        <div className="side-head-top">
          <p className="mono-tag">{az ? "Növbə" : "Queue"}</p>
          <h2 id="incident-list-title">{m.incidents} <span className="side-count">{rows.length}</span></h2>
          <button type="button" className="sort-toggle" onClick={() => setSort((s) => (s === "risk" ? "time" : "risk"))} aria-label={`${m.sort}: ${sort === "risk" ? m.sortRisk : m.sortTime}`}>
            <ArrowDownWideNarrow size={14} aria-hidden="true" />{sort === "risk" ? m.sortRisk : m.sortTime}
          </button>
        </div>
        <div className="chips" role="radiogroup" aria-label={m.filter}>
          {chips.map(([id, label]) => (
            <button key={id} type="button" role="radio" aria-checked={filter === id} className="chip" onClick={() => onFilter(id)}>
              {label}<span>{incidents.filter((i) => matches(i, id)).length}</span>
            </button>
          ))}
        </div>
      </header>
      <div className="side-scroll" onMouseLeave={() => onHover(null)}>
        <DataState loading={loading} error={incidents.length ? null : error} onRetry={onRetry}>
          {rows.length === 0 ? (
            <div className="side-empty">
              <SearchX size={22} strokeWidth={1.6} aria-hidden="true" />
              <p>{m.none}</p>
              {filter !== "all" && <button type="button" className="chip" onClick={() => onFilter("all")}>{m.filterAll}</button>}
            </div>
          ) : (
            <ul className="incident-rows" key={`${filter}-${sort}`}>
              {rows.map((i, index) => {
                const h = incidentHeading(i);
                return (
                  <li key={i.id} style={{ "--i": Math.min(index, 12) } as React.CSSProperties}>
                    <button
                      type="button"
                      className={`incident-row incident-row--${i.risk.toLowerCase()}${isClosed(i) ? " incident-row--closed" : ""}`}
                      onClick={() => onSelect(i)}
                      onMouseEnter={() => onHover(i.id)}
                      onFocus={() => onHover(i.id)}
                      onBlur={() => onHover(null)}
                    >
                      <span className="incident-row-dot" aria-hidden="true" />
                      <span className="incident-row-main">
                        <span className="incident-row-line">
                          <span className="incident-row-title">{h.title}</span>
                          <span className="incident-row-id">{i.displayId}</span>
                        </span>
                        <span className="incident-row-line incident-row-sub">
                          <MapPin size={12} aria-hidden="true" /><span className="incident-row-place">{h.place}</span>
                          <Clock3 size={12} aria-hidden="true" /><time dateTime={i.timestamp} title={formatWorkspaceTime(i.timestamp, lang)}>{relative(i.timestamp, lang)}</time>
                        </span>
                        <span className="incident-row-line incident-row-meta">
                          <RiskBadge risk={i.risk} />
                          <StatusBadge status={i.status} />
                          <span className="incident-row-num">{formatKm2(incidentArea(i))}</span>
                        </span>
                      </span>
                      <ChevronRight className="incident-row-go" size={16} aria-hidden="true" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </DataState>
      </div>
    </section>
  );
}
