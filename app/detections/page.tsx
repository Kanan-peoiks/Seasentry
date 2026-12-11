"use client";

import { Suspense, useCallback, useMemo, useRef, useState } from "react";
import { useSearchParams } from "next/navigation";
import { ChevronLeft, ChevronRight, Clock3, FlaskConical, Layers3, MapPin, RotateCcw, SearchX, SlidersHorizontal, ShieldCheck, Sigma, Target } from "lucide-react";
import AppShell from "@/components/AppShell";
import DataState from "@/components/ui/DataState";
import SarView from "@/components/detections/SarView";
import DetectionsMap, { type DetectionsMapHandle } from "@/components/detections/DetectionsMap";
import Button from "@/components/ui/Button";
import { DETECTION_STATUSES, HIGH_CONFIDENCE, MOCK_SPILLS, REGIONS, SOURCE_TYPES, STATUS_COLOR, type DetectionStatus, type SourceType, type SpillDetection } from "@/lib/detections/mockSpills";
import { sceneExtentKm, SAR_SIZE } from "@/lib/detections/sar";
import { DETECTION_STRINGS, type DetectionStrings } from "@/lib/detections/strings";
import { useLanguage } from "@/lib/useLanguage";
import { formatWorkspaceTime, setWorkspaceQuery } from "@/lib/workspace-url";

export default function DetectionsPage() {
  return (
    <AppShell active="detections">
      <Suspense fallback={<DataState loading />}>
        <DetectionsContent />
      </Suspense>
    </AppShell>
  );
}

const DAY_MS = 86_400_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const fmtArea = (km2: number) => `${km2 < 1 ? km2.toFixed(2) : km2.toFixed(1)} km²`;
const pct = (v: number) => `${Math.round(v * 100)}%`;

type Filters = { from: string; to: string; region: string; source: SourceType | "all"; minConfidence: number; statuses: DetectionStatus[] };
const defaultFilters = (): Filters => ({ from: isoDay(Date.now() - 30 * DAY_MS), to: isoDay(Date.now()), region: "all", source: "all", minConfidence: 0.5, statuses: [...DETECTION_STATUSES] });

function matches(d: SpillDetection, f: Filters) {
  const t = Date.parse(d.detectedAt);
  return t >= Date.parse(`${f.from}T00:00:00Z`) && t <= Date.parse(`${f.to}T23:59:59Z`)
    && (f.region === "all" || d.region === f.region)
    && (f.source === "all" || d.sourceType === f.source)
    && d.confidence >= f.minConfidence
    && f.statuses.includes(d.status);
}

function relative(iso: string, lang: "en" | "az") {
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const h = Math.round((Date.now() - Date.parse(iso)) / 3_600_000);
  return h < 48 ? rtf.format(-h, "hour") : rtf.format(-Math.round(h / 24), "day");
}

function StatusPill({ status, s }: { status: DetectionStatus; s: DetectionStrings }) {
  return <span className={`pill det-pill det-pill--${status}`}>{s.status_[status]}</span>;
}

function Kpi({ label, hint, value, icon: Icon, text, index }: { label: string; hint: string; value: string; icon: React.ElementType; text?: boolean; index: number }) {
  return (
    <div className="kpi kpi--static" style={{ "--i": index } as React.CSSProperties}>
      <span className="kpi-icon" aria-hidden="true"><Icon size={16} strokeWidth={1.8} /></span>
      <span className="kpi-text"><span className="kpi-label">{label}</span><span className="kpi-hint">{hint}</span></span>
      <strong className={`kpi-value${text ? " kpi-value--text" : ""}`} title={text ? value : undefined}>{value}</strong>
    </div>
  );
}

function DetectionsContent() {
  const { lang } = useLanguage();
  const s = DETECTION_STRINGS[lang];
  const params = useSearchParams();
  const mapRef = useRef<DetectionsMapHandle>(null);
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(() => params.get("detection"));
  const set = <K extends keyof Filters>(key: K, value: Filters[K]) => setFilters((f) => ({ ...f, [key]: value }));

  const rows = useMemo(() => MOCK_SPILLS.filter((d) => matches(d, filters)).sort((a, b) => Date.parse(b.detectedAt) - Date.parse(a.detectedAt)), [filters]);
  const selected = selectedId ? MOCK_SPILLS.find((d) => d.id === selectedId) ?? null : null;

  // Header stats follow the filters; rejected look-alikes are counted apart from slicks.
  const stats = useMemo(() => {
    const slicks = rows.filter((d) => d.status !== "rejected");
    const byRegion = new Map<string, number>();
    slicks.forEach((d) => byRegion.set(d.region, (byRegion.get(d.region) ?? 0) + 1));
    const top = [...byRegion.entries()].sort((a, b) => b[1] - a[1])[0];
    return {
      total: slicks.length,
      rejected: rows.length - slicks.length,
      area: slicks.reduce((sum, d) => sum + d.areaKm2, 0),
      high: slicks.filter((d) => d.confidence >= HIGH_CONFIDENCE).length,
      hotspot: top ? { region: top[0], count: top[1] } : null,
    };
  }, [rows]);

  const select = useCallback((d: SpillDetection | null) => {
    setSelectedId(d?.id ?? null);
    setHoveredId(null);
    setWorkspaceQuery({ detection: d?.id ?? null }, true);
    if (d) {
      setSheetOpen(true);
      mapRef.current?.flyTo(d);
    }
  }, []);

  const mapLabels = useMemo(() => ({ cluster: s.cluster, status: s.status_, confidence: s.confidence, region: s.region, tilesDown: s.tilesDown }), [s]);
  const toggleStatus = (status: DetectionStatus) => set("statuses", filters.statuses.includes(status) ? filters.statuses.filter((x) => x !== status) : [...filters.statuses, status]);
  const changed = JSON.stringify(filters) !== JSON.stringify(defaultFilters());

  return (
    <div className={`map-page det-page${sheetOpen ? " map-page--sheet-open" : ""}`}>
      <h1 className="sr-only">{s.pageTitle}</h1>

      <div className="status-row">
        <div className="kpis" role="group" aria-label={lang === "az" ? "Xülasə" : "Summary"}>
          <Kpi index={0} label={s.kpiTotal} hint={s.kpiTotalHint(stats.rejected)} value={String(stats.total)} icon={Layers3} />
          <Kpi index={1} label={s.kpiArea} hint={s.kpiAreaHint} value={stats.area.toFixed(1)} icon={Sigma} />
          <Kpi index={2} label={s.kpiHigh} hint={s.kpiHighHint(Math.round(HIGH_CONFIDENCE * 100))} value={String(stats.high)} icon={ShieldCheck} />
          <Kpi index={3} label={s.kpiHotspot} hint={stats.hotspot ? s.kpiHotspotHint(stats.hotspot.count) : s.none} value={stats.hotspot?.region ?? s.none} icon={Target} text />
        </div>
      </div>

      <button type="button" className="sort-toggle det-filters-toggle" aria-expanded={filtersOpen} aria-controls="det-filters" onClick={() => setFiltersOpen((v) => !v)}>
        <SlidersHorizontal size={13} aria-hidden="true" />{s.filters}{changed ? " •" : ""}
      </button>
      <form id="det-filters" className={`det-filters${filtersOpen ? " det-filters--open" : ""}`} role="search" aria-label={s.filters} onSubmit={(e) => e.preventDefault()}>
        <label className="det-field">{s.from}<input className="ui-input" type="date" name="from" value={filters.from} max={filters.to} onChange={(e) => e.target.value && set("from", e.target.value)} /></label>
        <label className="det-field">{s.to}<input className="ui-input" type="date" name="to" value={filters.to} min={filters.from} onChange={(e) => e.target.value && set("to", e.target.value)} /></label>
        <label className="det-field">{s.region}
          <select className="ui-input" name="region" value={filters.region} onChange={(e) => set("region", e.target.value)}>
            <option value="all">{s.allRegions}</option>
            {REGIONS.map((r) => <option key={r} value={r}>{r}</option>)}
          </select>
        </label>
        <label className="det-field">{s.source}
          <select className="ui-input" name="source" value={filters.source} onChange={(e) => set("source", e.target.value as Filters["source"])}>
            <option value="all">{s.allSources}</option>
            {SOURCE_TYPES.map((t) => <option key={t} value={t}>{s.source_[t]}</option>)}
          </select>
        </label>
        {/* Explicit for/id: <output> is itself labelable, so a wrapping label would name it instead of the slider. */}
        <label className="det-field det-field--range" htmlFor="det-min-confidence">
          <span>{s.minConfidence} <output htmlFor="det-min-confidence">{pct(filters.minConfidence)}</output></span>
          <input id="det-min-confidence" type="range" name="min-confidence" aria-valuetext={pct(filters.minConfidence)} min={0.5} max={0.95} step={0.05} value={filters.minConfidence} onChange={(e) => set("minConfidence", Number(e.target.value))} />
        </label>
        <fieldset className="det-field det-statuses">
          <legend>{s.status}</legend>
          <div className="chips">
            {DETECTION_STATUSES.map((st) => (
              <button key={st} type="button" className="chip" aria-pressed={filters.statuses.includes(st)} onClick={() => toggleStatus(st)}>
                <i className="det-swatch" style={{ background: STATUS_COLOR[st] }} aria-hidden="true" />{s.status_[st]}
              </button>
            ))}
          </div>
        </fieldset>
        <button type="button" className="sort-toggle det-reset" onClick={() => setFilters(defaultFilters())} disabled={!changed}><RotateCcw size={13} aria-hidden="true" />{s.reset}</button>
      </form>

      <div className="map-page-main">
        <section className="map-page-map" aria-label={s.mapLabel}>
          <DetectionsMap ref={mapRef} detections={rows} selectedId={selected?.id ?? null} hoveredId={hoveredId} onSelect={select} labels={mapLabels} label={s.mapLabel} />
          <span className="demo-badge demo-badge--map"><FlaskConical size={13} aria-hidden="true" />{s.demoBadge}</span>
          <ul className="map-legend det-legend" aria-label={s.legendStatus}>
            <li>{DETECTION_STATUSES.map((st) => <span key={st}><i className="lg-swatch" style={{ background: STATUS_COLOR[st] }} />{s.status_[st]}</span>)}</li>
            <li><span><i className="det-opacity-ramp" />{s.legendOpacity}</span></li>
          </ul>
        </section>

        <aside className="map-page-side" aria-label={s.listTitle}>
          <button type="button" className="sheet-toggle" aria-expanded={sheetOpen} onClick={() => setSheetOpen((v) => !v)}>
            <span className="sheet-grip" aria-hidden="true" />{s.listTitle} ({rows.length})
          </button>
          {selected ? <Detail d={selected} s={s} lang={lang} onBack={() => select(null)} onFly={() => mapRef.current?.flyTo(selected)} /> : (
            <section className="side-section" aria-labelledby="det-list-title">
              <header className="side-head">
                <div className="side-head-top">
                  <p className="mono-tag">{s.listTag}</p>
                  <h2 id="det-list-title">{s.listTitle} <span className="side-count">{rows.length}</span></h2>
                </div>
              </header>
              <div className="side-scroll">
                {rows.length === 0 ? (
                  <div className="side-empty"><span className="side-empty-icon"><SearchX size={18} aria-hidden="true" /></span><p className="side-empty-title">{s.emptyTitle}</p><p className="side-empty-hint">{s.emptyHint}</p></div>
                ) : (
                  <ul className="incident-rows det-rows">
                    {rows.map((d, i) => (
                      <li key={d.id} style={{ "--i": Math.min(i, 12) } as React.CSSProperties}>
                        <button type="button" className={`incident-row det-row${d.status === "closed" || d.status === "rejected" ? " incident-row--closed" : ""}`} style={{ "--row-risk": STATUS_COLOR[d.status] } as React.CSSProperties}
                          onClick={() => select(d)} onMouseEnter={() => setHoveredId(d.id)} onMouseLeave={() => setHoveredId(null)} onFocus={() => setHoveredId(d.id)} onBlur={() => setHoveredId(null)}>
                          <span className="incident-row-dot" aria-hidden="true" style={{ opacity: 0.35 + 0.65 * ((d.confidence - 0.55) / 0.43) }} />
                          <span className="incident-row-main">
                            <span className="incident-row-line"><span className="incident-row-title">{d.region}</span><span className="incident-row-id">{d.id}</span></span>
                            <span className="incident-row-line incident-row-sub">
                              <Clock3 size={12} aria-hidden="true" /><time dateTime={d.detectedAt}>{relative(d.detectedAt, lang)}</time>
                              <span aria-hidden="true">·</span><span>{fmtArea(d.areaKm2)}</span>
                              <span aria-hidden="true">·</span><span>{s.source_[d.sourceType]}</span>
                            </span>
                            <span className="incident-row-line incident-row-meta"><StatusPill status={d.status} s={s} /><span className="incident-row-num">{s.confidence} {pct(d.confidence)}</span></span>
                          </span>
                          <ChevronRight size={16} className="incident-row-go" aria-hidden="true" />
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </section>
          )}
        </aside>
      </div>
    </div>
  );
}

function Detail({ d, s, lang, onBack, onFly }: { d: SpillDetection; s: DetectionStrings; lang: "en" | "az"; onBack: () => void; onFly: () => void }) {
  const extent = sceneExtentKm(d);
  return (
    <section className="side-section detail det-detail" aria-labelledby="det-detail-title">
      <header className={`detail-head det-detail-head det-detail-head--${d.status}`}>
        <button type="button" className="link-back" onClick={onBack}><ChevronLeft size={14} aria-hidden="true" />{s.back}</button>
        <h2 id="det-detail-title">{d.region}</h2>
        <div className="detail-sub"><span className="incident-row-id">{d.id}</span><StatusPill status={d.status} s={s} />{d.kind === "lookalike" && <span className="pill det-pill det-pill--rejected">{s.lookalike}</span>}</div>
      </header>
      <div className="side-scroll">
        <div className="detail-body">
          <div>
            <h3 className="detail-h3">{s.sarTitle}</h3>
            <SarView key={d.id} detection={d} s={s} />
          </div>
          {d.lookalikeReason && <p className="detail-viewonly">{s.lookalikeReason[d.lookalikeReason]}</p>}
          <div>
            <h3 className="detail-h3">{s.metadata}</h3>
            <dl className="facts">
              <div><dt>{s.detected}</dt><dd>{formatWorkspaceTime(d.detectedAt, lang)} AZT</dd></div>
              <div><dt>{s.confidence}</dt><dd>{pct(d.confidence)}</dd></div>
              <div><dt>{s.area}</dt><dd>{fmtArea(d.areaKm2)}</dd></div>
              <div><dt>{s.length}</dt><dd>{d.lengthKm.toFixed(1)} km</dd></div>
              <div><dt>{s.wind}</dt><dd>{d.windSpeedMs.toFixed(1)} m/s</dd></div>
              <div><dt>{s.sourceGuess}</dt><dd>{s.source_[d.sourceType]}</dd></div>
              <div className="facts-wide"><dt>{s.position}</dt><dd>{d.lat.toFixed(4)}° N, {d.lon.toFixed(4)}° E</dd></div>
              <div><dt>{s.scene}</dt><dd>{s.sceneValue(extent, (extent / SAR_SIZE) * 1000)}</dd></div>
              <div><dt>{s.sensor}</dt><dd>{s.sensorValue}</dd></div>
            </dl>
          </div>
          <p className="det-note">{s.demoNote}</p>
          <div className="detail-actions">
            <Button onClick={onFly}><MapPin size={14} aria-hidden="true" />{s.flyTo}</Button>
          </div>
        </div>
      </div>
    </section>
  );
}
