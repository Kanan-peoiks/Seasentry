"use client";

import { Suspense, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { useSearchParams } from "next/navigation";
import { Crosshair, Eye, MapPinPlus, Radar, X } from "lucide-react";
import AppShell from "@/components/AppShell";
import MapPanel, { DEFAULT_MAP_LAYERS, type AisVessel, type Basemap, type MapHandle, type MapLayerId, type MapLayers, type SarWindow } from "@/components/MapPanel";
import ManualIncidentForm from "@/components/incidents/ManualIncidentForm";
import StatusRow, { type ListFilter } from "@/components/ops/StatusRow";
import LayersPanel from "@/components/ops/LayersPanel";
import MapLegend from "@/components/ops/MapLegend";
import IncidentList from "@/components/ops/IncidentList";
import IncidentDetail from "@/components/ops/IncidentDetail";
import Button from "@/components/ui/Button";
import Notice from "@/components/ui/Notice";
import DataState from "@/components/ui/DataState";
import { useIncidentStore, LIVE_INCIDENT_ID } from "@/lib/incident-store";
import { useSpillSourceEstimate } from "@/lib/useSpillSourceEstimate";
import { canOperate } from "@/lib/auth";
import { useSession } from "@/lib/session";
import { useLanguage } from "@/lib/useLanguage";
import { setWorkspaceQuery } from "@/lib/workspace-url";
import { getStoredBasemap, setStoredBasemap, subscribeBasemap } from "@/lib/basemap";
import type { Incident } from "@/lib/types";

export default function DashboardPage() {
  return (
    <AppShell active="dashboard">
      <Suspense fallback={<DataState loading />}>
        <DashboardContent />
      </Suspense>
    </AppShell>
  );
}

const DAY_MS = 86_400_000;
const REFRESH_MS = 60_000;
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);

type Mode = "none" | "report" | "scan";
type ScanState = { state: "idle" } | { state: "running" } | { state: "done"; tone: "info" | "error" | "success"; message: string };
type Ais = { state: "idle" } | { state: "loading" } | { state: "ok"; vessels: AisVessel[] } | { state: "error" };

/** ?layers=vessels,ais turns layers on (used by the old /vessels and /ai-analysis links). */
function initialLayers(param: string | null): MapLayers {
  const next = { ...DEFAULT_MAP_LAYERS };
  (param ?? "").split(",").forEach((id) => { if (id in next) next[id as MapLayerId] = true; });
  return next;
}

function CoordinateForm({ onSubmit }: { onSubmit: (lat: number, lng: number) => void }) {
  const { t } = useLanguage();
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [error, setError] = useState(false);
  return (
    <form
      className="coord-form"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        const la = Number(lat.replace(",", "."));
        const ln = Number(lng.replace(",", "."));
        const valid = lat.trim() !== "" && lng.trim() !== "" && la >= 36 && la <= 47.5 && ln >= 46 && ln <= 55.5;
        setError(!valid);
        if (valid) onSubmit(la, ln);
      }}
    >
      <label className="ui-field">{t.mapPanel.latitude}<input className="ui-input" name="lat" inputMode="decimal" autoComplete="off" value={lat} onChange={(e) => setLat(e.target.value)} placeholder="40.15" aria-invalid={error} aria-describedby={error ? "coord-error" : undefined} /></label>
      <label className="ui-field">{t.mapPanel.longitude}<input className="ui-input" name="lng" inputMode="decimal" autoComplete="off" value={lng} onChange={(e) => setLng(e.target.value)} placeholder="50.05" aria-invalid={error} aria-describedby={error ? "coord-error" : undefined} /></label>
      <Button type="submit"><Crosshair size={14} aria-hidden="true" />{t.mapPanel.useCoords}</Button>
      {error && <span id="coord-error" className="ui-field-error coord-error" role="alert">{t.mapPanel.coordsInvalid}</span>}
    </form>
  );
}

function DashboardContent() {
  const { t, lang } = useLanguage();
  const m = t.map;
  const params = useSearchParams();
  const { user } = useSession();
  const canAct = canOperate(user);
  const { incidents, vessels, riskZones, loading, refreshing, error, lastUpdated, reloadIncidents, hasLiveIncident, ingestIncident, getIncidentById } = useIncidentStore();
  const mapRef = useRef<MapHandle>(null);

  const selectedId = params.get("incident");
  const selected = selectedId ? getIncidentById(selectedId) ?? null : null;
  const [layers, setLayers] = useState<MapLayers>(() => initialLayers(params.get("layers")));
  const [sarOpacity, setSarOpacity] = useState(0.85);
  const [sarWindow, setSarWindow] = useState<SarWindow>({ days: 30, pass: null });
  const basemap = useSyncExternalStore<Basemap>(subscribeBasemap, getStoredBasemap, () => "map");
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [mode, setMode] = useState<Mode>("none");
  const [pendingCoords, setPendingCoords] = useState<{ lat: number; lng: number } | null>(null);
  const [scan, setScan] = useState<ScanState>({ state: "idle" });
  const [scanTo, setScanTo] = useState(() => isoDay(Date.now()));
  const [scanFrom, setScanFrom] = useState(() => isoDay(Date.now() - 30 * DAY_MS));
  const [ais, setAis] = useState<Ais>({ state: "idle" });
  const [listFilter, setListFilter] = useState<ListFilter>("all");

  // Auto-refresh while the tab is visible.
  useEffect(() => {
    const id = window.setInterval(() => { if (document.visibilityState === "visible") void reloadIncidents(); }, REFRESH_MS);
    return () => window.clearInterval(id);
  }, [reloadIncidents]);

  // Live AIS is a ~20 s snapshot from the backend: fetched when the layer is first switched on.
  useEffect(() => {
    if (!layers.ais || ais.state !== "idle") return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- starts the request the layer asked for
    setAis({ state: "loading" });
    fetch("/api/vessels/live?region=caspian", { cache: "no-store" })
      .then(async (res) => {
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error();
        setAis({ state: "ok", vessels: Array.isArray(data?.vessels) ? data.vessels : [] });
      })
      .catch(() => setAis({ state: "error" }));
  }, [layers.ais, ais.state]);

  const select = (incident: Incident | null) => {
    setWorkspaceQuery({ incident: incident?.id ?? null }, true);
    setHoveredId(null);
    if (incident) {
      setSheetOpen(true);
      mapRef.current?.focusIncident(incident);
    }
  };

  // A shared link (?incident=…) flies to the incident once it has loaded.
  const flownTo = useRef<string | null>(null);
  useEffect(() => {
    if (!selected || flownTo.current === selected.id) return;
    flownTo.current = selected.id;
    const timer = window.setTimeout(() => mapRef.current?.focusIncident(selected), 300);
    return () => window.clearTimeout(timer);
  }, [selected]);

  // Drift estimates for the calculated layer: the selected incident and the demo scenario.
  const liveIncident = hasLiveIncident ? incidents.find((i) => i.id === LIVE_INCIDENT_ID) ?? null : null;
  const { estimate: liveEstimate } = useSpillSourceEstimate(layers.drift ? liveIncident : null);
  const { estimate: selectedEstimate } = useSpillSourceEstimate(layers.drift ? selected : null);
  const sourceEstimates = useMemo(() => {
    const out: Record<string, typeof liveEstimate> = {};
    if (liveIncident) out[liveIncident.id] = liveEstimate;
    if (selected) out[selected.id] = selectedEstimate;
    return out;
  }, [liveIncident, liveEstimate, selected, selectedEstimate]);

  const mapVessels = useMemo(() => vessels.map((v) => ({ id: v.id, name: v.name, portId: v.portId, lat: v.lat, lng: v.lng, distanceKm: 0, speedKnots: v.speedKnots, heading: v.heading, status: (v.status === "Suspicious" || v.status === "Response" ? "Transiting" : v.status) as "In port" | "Approaching" | "Transiting", type: v.type })), [vessels]);

  const runScan = async (lat: number, lng: number) => {
    setScan({ state: "running" });
    try {
      const res = await fetch("/api/detect", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ lat, lng, fromDate: scanFrom, toDate: scanTo }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok) {
        setScan({ state: "done", tone: "error", message: t.dashboard.scanError(data?.error || `HTTP ${res.status}`) });
        return;
      }
      if (data?.created && data.incident) {
        const incident = ingestIncident(data.incident);
        setScan({ state: "done", tone: "success", message: t.dashboard.scanCreated });
        select(incident);
        return;
      }
      if (data?.droppedOnLand) {
        setScan({ state: "done", tone: "info", message: t.ops.droppedOnLand });
        return;
      }
      setScan({ state: "done", tone: "info", message: t.dashboard.scanNoneFound(Math.round((data?.aiProbability ?? 0) * 100)) });
    } catch {
      setScan({ state: "done", tone: "error", message: t.dashboard.scanError(t.auth.serverUnavailable) });
    }
  };

  const pick = (lat: number, lng: number) => {
    const current = mode;
    setMode("none");
    if (current === "scan") void runScan(lat, lng);
    else if (current === "report") setPendingCoords({ lat, lng });
  };
  const toggleMode = (next: Mode) => setMode((v) => (v === next ? "none" : next));
  const showContext = mode !== "none" || scan.state !== "idle" || (error && !loading) || (selectedId && !loading && !selected);
  const aisNote = ais.state === "loading" ? m.aisLoading : ais.state === "ok" ? m.aisCount(ais.vessels.length) : ais.state === "error" ? m.aisFailed : undefined;

  return (
    <div className={`map-page${sheetOpen ? " map-page--sheet-open" : ""}`}>
      <h1 className="sr-only">{t.dashboard.title}</h1>
      <StatusRow incidents={incidents} loading={loading || (Boolean(error) && incidents.length === 0)} lastUpdated={lastUpdated} refreshing={refreshing} onRefresh={() => void reloadIncidents()} filter={listFilter} onFilter={(f) => { setListFilter(f); if (selected) select(null); }} />

      <div className="map-page-main">
        <section className="map-page-map" aria-label={t.mapPanel.title}>
          <MapPanel
            ref={mapRef}
            label={t.mapPanel.title}
            incidents={incidents}
            vessels={mapVessels}
            riskZones={riskZones}
            layers={layers}
            basemap={basemap}
            sarOpacity={sarOpacity}
            sarWindow={sarWindow}
            selectedId={selected?.id ?? null}
            hoveredId={hoveredId}
            aisVessels={ais.state === "ok" ? ais.vessels : undefined}
            liveIncidentId={hasLiveIncident ? LIVE_INCIDENT_ID : null}
            sourceEstimates={sourceEstimates}
            onIncidentSelect={select}
            placementMode={mode !== "none"}
            placementHint={mode === "scan" ? t.mapPanel.clickToScan : mode === "report" ? t.mapPanel.clickToPlaceIncident : undefined}
            onMapClick={pick}
            onPlacementCancel={() => setMode("none")}
            viewPadding={[48, 48, 64, 24]}
          />

          <div className="map-dock" role="toolbar" aria-label={lang === "az" ? "Əsas əməliyyatlar" : "Main actions"}>
            {canAct ? (
              <>
                <button type="button" className="dock-btn" aria-pressed={mode === "scan"} onClick={() => toggleMode("scan")} disabled={scan.state === "running"}><Radar size={15} aria-hidden="true" />{m.scan}</button>
                <span className="dock-sep" aria-hidden="true" />
                <button type="button" className="dock-btn dock-btn--dark" aria-pressed={mode === "report"} onClick={() => toggleMode("report")}><MapPinPlus size={15} aria-hidden="true" />{m.report}</button>
              </>
            ) : (
              <span className="dock-note"><Eye size={15} aria-hidden="true" />{user?.isDemo
                ? (lang === "az" ? "Baxış rejimi — hadisəyə klikləyib sübutlara bax" : "View-only demo — click an incident to see the evidence")
                : (lang === "az" ? "Yalnız baxış — qərarlar üçün operator hesabı lazımdır" : "View-only access — decisions need an operator account")}</span>
            )}
          </div>
          <div className="map-tools map-tools--right">
            <LayersPanel layers={layers} onChange={setLayers} basemap={basemap} onBasemapChange={setStoredBasemap} sarOpacity={sarOpacity} onSarOpacityChange={setSarOpacity} sarWindow={sarWindow} onSarWindowChange={setSarWindow} aisNote={aisNote} />
          </div>

          {showContext && (
            <div className="map-context" aria-live="polite">
              {mode !== "none" && (
                <div className="map-context-panel">
                  <p>{mode === "scan" ? t.dashboard.placingScan : t.dashboard.placingReport} <span className="hide-sm muted">{t.mapPanel.escToCancel}</span></p>
                  {mode === "scan" && (
                    <div className="scan-window">
                      <label className="ui-field">{t.dashboard.scanFrom}<input className="ui-input" type="date" name="scan-from" value={scanFrom} max={scanTo} onChange={(e) => setScanFrom(e.target.value)} /></label>
                      <label className="ui-field">{t.dashboard.scanTo}<input className="ui-input" type="date" name="scan-to" value={scanTo} min={scanFrom} onChange={(e) => setScanTo(e.target.value)} /></label>
                    </div>
                  )}
                  <CoordinateForm onSubmit={pick} />
                  <Button variant="ghost" onClick={() => setMode("none")}><X size={14} aria-hidden="true" />{t.dashboard.cancel}</Button>
                </div>
              )}
              {scan.state === "running" && <Notice>{t.dashboard.scanRunning}</Notice>}
              {scan.state === "done" && <Notice tone={scan.tone} action={<Button variant="ghost" onClick={() => setScan({ state: "idle" })}>{t.common.close}</Button>}>{scan.message}</Notice>}
              {error && !loading && <Notice tone="error" action={<Button onClick={() => void reloadIncidents()} busy={refreshing}>{t.session.retry}</Button>}>{incidents.length ? t.dashboard.refreshFailed : error}</Notice>}
              {selectedId && !loading && !selected && <Notice tone="warning" action={<Button onClick={() => select(null)}>{t.common.close}</Button>}>{t.dashboard.incidentNotFound}</Notice>}
            </div>
          )}

          <MapLegend />
        </section>

        <aside className="map-page-side" aria-label={m.incidents}>
          <button type="button" className="sheet-toggle" aria-expanded={sheetOpen} onClick={() => setSheetOpen((v) => !v)}>
            <span className="sheet-grip" aria-hidden="true" />{sheetOpen ? m.hideList : m.showList}
          </button>
          {selected ? (
            <IncidentDetail key={selected.id} incident={selected} vessels={mapVessels} onBack={() => select(null)} />
          ) : (
            <IncidentList incidents={incidents} loading={loading} error={error} onRetry={() => void reloadIncidents()} onSelect={select} onHover={setHoveredId} filter={listFilter} onFilter={setListFilter} canAct={canAct} />
          )}
        </aside>
      </div>

      {pendingCoords && (
        <ManualIncidentForm
          lat={pendingCoords.lat}
          lng={pendingCoords.lng}
          onClose={() => setPendingCoords(null)}
          onCreated={(incident) => {
            setPendingCoords(null);
            select(incident);
          }}
        />
      )}
    </div>
  );
}
