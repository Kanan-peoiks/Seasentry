"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown } from "lucide-react";
import type { Incident } from "@/lib/types";
import type { Vessel } from "@/lib/mock-data";
import { PLATFORMS } from "@/lib/caspian-context";
import { bearingDeg, compass, distanceKm, formatKm2 } from "@/lib/geo";
import { getCurrentAt, type CurrentAt } from "@/lib/weather";
import { useSpillSourceEstimate } from "@/lib/useSpillSourceEstimate";
import { useIncidentStore } from "@/lib/incident-store";
import { useSession } from "@/lib/session";
import { canOperate } from "@/lib/auth";
import { decisionActions, isMeasuredScan, type DecisionAction } from "@/lib/incident-metrics";
import { deriveAiImpact, deriveResponseMaterials } from "@/lib/spill-physics";
import { archiveIncidentReport, downloadIncidentPdf } from "@/lib/reports";
import { formatWorkspaceDateTime } from "@/lib/workspace-url";
import { useLanguage } from "@/lib/useLanguage";
import RiskBadge from "@/components/ui/RiskBadge";
import StatusBadge from "@/components/ui/StatusBadge";
import Button from "@/components/ui/Button";
import { incidentArea } from "@/components/ops/IncidentList";

/** Closest platform or vessel to the slick, with distance and direction from it. */
function nearest(incident: Incident, vessels: Vessel[]) {
  const all = [
    ...PLATFORMS.map((p) => ({ name: p.name, lat: p.lat, lng: p.lng })),
    ...vessels.map((v) => ({ name: v.name, lat: v.lat, lng: v.lng })),
  ].map((s) => ({ ...s, km: distanceKm(incident.lat, incident.lng, s.lat, s.lng) }));
  const best = all.sort((a, b) => a.km - b.km)[0];
  return best ? `${best.name}, ${best.km < 10 ? best.km.toFixed(1) : Math.round(best.km)} km ${compass(bearingDeg(incident.lat, incident.lng, best.lat, best.lng))}` : "—";
}

function useCurrentAt(incident: Incident) {
  const key = `${incident.lat}|${incident.lng}|${incident.timestamp}`;
  const [state, setState] = useState<{ key: string; data: CurrentAt | null } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    getCurrentAt(incident.lat, incident.lng, incident.timestamp, controller.signal)
      .then((r) => setState({ key, data: r.ok ? r.data : null }))
      .catch(() => { /* superseded */ });
    return () => controller.abort();
    // `key` captures every incident field the request depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return state?.key === key ? state : null;
}

type Props = { incident: Incident; vessels: Vessel[]; onBack: () => void };

export default function IncidentDetail({ incident, vessels, onBack }: Props) {
  const { t, lang } = useLanguage();
  const m = t.map;
  const d = t.incidentDetail;
  const { user } = useSession();
  const canAct = canOperate(user);
  const { applyHumanAction, pendingActionId } = useIncidentStore();
  const { wind, sea, estimate } = useSpillSourceEstimate(incident);
  const current = useCurrentAt(incident);
  const [menuOpen, setMenuOpen] = useState(false);
  const [message, setMessage] = useState<{ id: string; tone: "ok" | "error"; text: string } | null>(null);
  const [reporting, setReporting] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  // Keyboard users land on "Back" when the detail opens.
  useEffect(() => { backRef.current?.focus({ preventScroll: true }); }, [incident.id]);
  useEffect(() => {
    if (!menuOpen) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menuOpen]);

  const actions = decisionActions(incident);
  const busy = pendingActionId !== null;
  const measured = isMeasuredScan(incident);
  const area = incidentArea(incident);
  const sar = incident.sarOverlayBase64 ?? incident.sarImageBase64;

  const run = async (action: DecisionAction) => {
    setMenuOpen(false);
    setMessage(null);
    const result = await applyHumanAction({ incidentId: incident.id, action, operatorName: user?.name || "Operator" });
    if (!result.ok) setMessage({ id: incident.id, tone: "error", text: result.error || d.decisionFailed });
  };

  const createReport = async () => {
    if (reporting) return;
    setReporting(true);
    setMessage(null);
    const materials = deriveResponseMaterials(incident, deriveAiImpact(incident, wind).volumeBbl);
    try {
      await downloadIncidentPdf(incident, materials, estimate, t, lang);
    } catch {
      setMessage({ id: incident.id, tone: "error", text: m.reportFailed });
      setReporting(false);
      return;
    }
    const archived = await archiveIncidentReport(incident, materials);
    setMessage({ id: incident.id, tone: archived.ok || archived.error === "simulation" ? "ok" : "error", text: archived.ok || archived.error === "simulation" ? m.reportReady : m.reportDownloaded });
    setReporting(false);
  };

  const num = (value: number | null | undefined, unit: string, extra?: string) =>
    value === null || value === undefined ? <span className="muted">—</span> : <><strong>{value}</strong> {unit}{extra && <span className="muted"> {extra}</span>}</>;

  return (
    <article className="side-section detail" aria-labelledby="detail-title">
      <header className="detail-head">
        <button ref={backRef} type="button" className="link-back" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />{m.back}</button>
        <h2 id="detail-title">{incident.title || incident.location}</h2>
        <p className="detail-sub"><span className="incident-row-id">{incident.displayId}</span><RiskBadge risk={incident.risk} /><StatusBadge status={incident.status} /></p>
      </header>

      <div className="side-scroll detail-body">
        <dl className="facts">
          <div><dt>{m.detected}</dt><dd>{formatWorkspaceDateTime(incident.timestamp, lang)}</dd></div>
          <div><dt>{m.area}</dt><dd className="num">{formatKm2(area)}</dd></div>
          <div><dt>{m.confidence}</dt><dd className="num">{measured ? `${Math.round(incident.aiProbability * 100)}%` : <span className="muted">{m.notScanned}</span>}</dd></div>
          <div><dt>{m.satellite}</dt><dd>{incident.detectionSource}</dd></div>
          <div><dt>{m.coordinates}</dt><dd className="num">{incident.lat.toFixed(4)}, {incident.lng.toFixed(4)}</dd></div>
          <div><dt>{m.nearest}</dt><dd>{nearest(incident, vessels)}</dd></div>
          {incident.responseStatus && <div className="facts-wide"><dt>{m.response}</dt><dd>{incident.responseStatus}</dd></div>}
        </dl>

        <figure className="detail-sar">
          {sar ? (
            // eslint-disable-next-line @next/next/no-img-element -- inline base64 scan imagery
            <img src={`data:image/png;base64,${sar}`} alt={`Sentinel-1 ${incident.displayId}`} />
          ) : <figcaption className="muted">{m.noSar}</figcaption>}
        </figure>

        <section aria-labelledby="detail-conditions">
          <h3 id="detail-conditions" className="detail-h3">{m.conditions}</h3>
          <dl className="conditions">
            <div><dt>{m.wind}</dt><dd>{num(wind ? Math.round(wind.windSpeedKnots) : null, "kn", wind ? compass(wind.windHeading) : undefined)}</dd></div>
            <div><dt>{m.waves}</dt><dd>{num(sea?.waveHeightM, "m")}</dd></div>
            <div><dt>{m.current}</dt><dd>{num(current?.data?.speedKt, "kn", current?.data ? `→ ${compass(current.data.towardDeg)}` : undefined)}</dd></div>
          </dl>
        </section>

        {canAct ? (
          <div className="detail-actions">
            <div className="menu" ref={menuRef}>
              <Button variant="primary" aria-expanded={menuOpen} aria-controls="status-menu" disabled={!actions.length || busy} busy={pendingActionId === incident.id} onClick={() => setMenuOpen((v) => !v)}>
                {m.changeStatus}<ChevronDown size={14} aria-hidden="true" />
              </Button>
              {menuOpen && (
                <ul id="status-menu" className="menu-list">
                  {actions.map((action) => (
                    <li key={action}><button type="button" onClick={() => void run(action)}>{d.actions[action]}</button></li>
                  ))}
                </ul>
              )}
            </div>
            <Button onClick={() => void createReport()} busy={reporting}>{m.createReport}</Button>
          </div>
        ) : <p className="muted">{m.viewOnly}</p>}
        {canAct && !actions.length && <p className="muted">{m.noActions}</p>}
        {message?.id === incident.id && <p className={message.tone === "error" ? "detail-msg detail-msg--error" : "detail-msg"} role="status">{message.text}</p>}
      </div>
    </article>
  );
}
