"use client";

import { useRef, useState } from "react";
import { ArrowDownWideNarrow, ChevronRight, Clock3, Inbox, MapPin, SearchX } from "lucide-react";
import type { Incident } from "@/lib/types";
import { formatKm2, polygonAreaM2 } from "@/lib/geo";
import { formatWorkspaceTime } from "@/lib/workspace-url";
import { useLanguage } from "@/lib/useLanguage";
import RiskBadge from "@/components/ui/RiskBadge";
import StatusBadge from "@/components/ui/StatusBadge";
import DataState from "@/components/ui/DataState";
import { matchesFilter, type ListFilter } from "@/components/ops/StatusRow";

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
  const min = Math.max(0, Math.round(diff / 60_000));
  if (min < 60) return rtf.format(-min, "minute");
  const h = Math.round(min / 60);
  if (h < 48) return rtf.format(-h, "hour");
  const d = Math.round(h / 24);
  if (d < 45) return rtf.format(-d, "day");
  return rtf.format(-Math.round(d / 30), "month");
}

/** Placeholder cards with the same footprint as real rows, so the queue doesn't jump when data lands. */
function SkeletonRows({ label }: { label: string }) {
  return (
    <div className="incident-rows incident-rows--skeleton" role="status" aria-busy="true">
      <span className="sr-only">{label}</span>
      {[0, 1, 2, 3].map((i) => (
        <div key={i} className="incident-row incident-row--skeleton" aria-hidden="true" style={{ "--i": i } as React.CSSProperties}>
          <span className="sk sk-dot" /><span className="incident-row-main"><span className="sk sk-line sk-line--title" /><span className="sk sk-line" /><span className="sk sk-line sk-line--short" /></span>
        </div>
      ))}
    </div>
  );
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
  /** Operators get a "scan or report" hint when the queue is empty; viewers don't. */
  canAct?: boolean;
};

export default function IncidentList({ incidents, loading, error, onRetry, onSelect, onHover, filter, onFilter, canAct = false }: Props) {
  const { t, lang } = useLanguage();
  const m = t.map;
  const az = lang === "az";
  const [sort, setSort] = useState<Sort>("risk");
  const chipRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const rows = incidents
    .filter((i) => matchesFilter(i, filter))
    .sort((a, b) => {
      const byTime = Date.parse(b.timestamp) - Date.parse(a.timestamp);
      if (sort === "time") return byTime;
      // Open incidents first, then by risk, newest first within a level.
      return Number(isClosed(a)) - Number(isClosed(b)) || RISK_ORDER[a.risk] - RISK_ORDER[b.risk] || byTime;
    });

  const chips: [ListFilter, string][] = [["all", m.filterAll], ["open", m.open], ["high", m.filterHigh], ["review", m.filterReview], ["cleaning", m.cleaning]];
  const checkedIndex = Math.max(0, chips.findIndex(([id]) => id === filter));

  // Radio-group keyboard pattern: one tab stop, arrows move and select.
  const onChipKey = (e: React.KeyboardEvent, index: number) => {
    const last = chips.length - 1;
    const next = e.key === "ArrowRight" || e.key === "ArrowDown" ? (index === last ? 0 : index + 1)
      : e.key === "ArrowLeft" || e.key === "ArrowUp" ? (index === 0 ? last : index - 1)
      : e.key === "Home" ? 0 : e.key === "End" ? last : -1;
    if (next < 0) return;
    e.preventDefault();
    onFilter(chips[next][0]);
    chipRefs.current[next]?.focus();
  };

  const empty = incidents.length === 0;
  const countsUnknown = loading || (empty && Boolean(error));
  const emptyTitle = empty ? (az ? "Hələ hadisə yoxdur" : "No incidents yet") : (az ? "Bu filtrə uyğun hadisə yoxdur" : "Nothing matches this filter");
  const emptyHint = empty
    ? (canAct ? (az ? "Xəritədə «Təsviri skan et» ilə radar keçidini yoxla və ya «Sızmanı bildir» ilə müşahidə əlavə et." : "Use Scan imagery to check a radar pass, or Report spill to log an observation.") : (az ? "Yeni müşahidələr burada avtomatik görünəcək." : "New observations will appear here automatically."))
    : (az ? "Bütün hadisələri görmək üçün filtri sıfırla." : "Clear the filter to see every incident.");

  return (
    <section className="side-section" aria-labelledby="incident-list-title">
      <header className="side-head">
        <div className="side-head-top">
          <p className="mono-tag">{az ? "Növbə" : "Queue"}</p>
          <h2 id="incident-list-title">{m.incidents} <span className="side-count">{countsUnknown ? "" : rows.length}</span></h2>
          <button type="button" className="sort-toggle" onClick={() => setSort((s) => (s === "risk" ? "time" : "risk"))} aria-label={`${m.sort}: ${sort === "risk" ? m.sortRisk : m.sortTime}`}>
            <ArrowDownWideNarrow size={14} aria-hidden="true" />{sort === "risk" ? m.sortRisk : m.sortTime}
          </button>
        </div>
        <div className="chips" role="radiogroup" aria-label={m.filter}>
          {chips.map(([id, label], index) => (
            <button
              key={id}
              ref={(el) => { chipRefs.current[index] = el; }}
              type="button"
              role="radio"
              aria-checked={filter === id}
              tabIndex={index === checkedIndex ? 0 : -1}
              className="chip"
              data-chip={id}
              onClick={() => onFilter(id)}
              onKeyDown={(e) => onChipKey(e, index)}
            >
              {label}<span aria-hidden="true">{countsUnknown ? "–" : incidents.filter((i) => matchesFilter(i, id)).length}</span>
            </button>
          ))}
        </div>
      </header>
      <div className="side-scroll" onMouseLeave={() => onHover(null)}>
        {loading && empty ? <SkeletonRows label={t.common.loading} /> : (
          <DataState error={empty ? error : null} onRetry={onRetry}>
            {rows.length === 0 ? (
              <div className="side-empty" role="status">
                <span className="side-empty-icon" aria-hidden="true">{empty ? <Inbox size={20} strokeWidth={1.6} /> : <SearchX size={20} strokeWidth={1.6} />}</span>
                <p className="side-empty-title">{emptyTitle}</p>
                <p className="side-empty-hint">{emptyHint}</p>
                {!empty && <button type="button" className="chip" onClick={() => onFilter("all")}>{az ? "Filtri sıfırla" : "Clear filter"}</button>}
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
        )}
      </div>
    </section>
  );
}
