"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, FileDown } from "lucide-react";
import type { Incident } from "@/lib/types";
import type { Vessel } from "@/lib/mock-data";
import { PLATFORMS } from "@/lib/caspian-context";
import { bearingDeg, compass, distanceKm, formatKm2 } from "@/lib/geo";
import { getCurrentAt, type CurrentAt } from "@/lib/weather";
import { useSpillSourceEstimate } from "@/lib/useSpillSourceEstimate";
import { useIncidentStore } from "@/lib/incident-store";
import { useSession } from "@/lib/session";
import { canOperate } from "@/lib/auth";
import { decisionActions, decisionStage, isMeasuredScan, type DecisionAction } from "@/lib/incident-metrics";
import { deriveAiImpact, deriveResponseMaterials } from "@/lib/spill-physics";
import { archiveIncidentReport, downloadIncidentPdf } from "@/lib/reports";
import { formatWorkspaceDateTime } from "@/lib/workspace-url";
import { useLanguage } from "@/lib/useLanguage";
import RiskBadge from "@/components/ui/RiskBadge";
import StatusBadge from "@/components/ui/StatusBadge";
import Button from "@/components/ui/Button";
import { incidentArea, incidentHeading } from "@/components/ops/IncidentList";

const STEPS = ["review", "confirmed", "cleaning", "resolved"] as const;
const STEP_OF = { pending: 0, escalated: 0, confirmed: 1, cleaning: 2, resolved: 3, rejected: -1 } as const;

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
  const [message, setMessage] = useState<{ id: string; tone: "ok" | "error"; text: string } | null>(null);
  const [reporting, setReporting] = useState(false);
  const [running, setRunning] = useState<DecisionAction | null>(null);
  const backRef = useRef<HTMLButtonElement>(null);

  // Keyboard users land on "Back" when the detail opens.
  useEffect(() => { backRef.current?.focus({ preventScroll: true }); }, [incident.id]);

  const actions = decisionActions(incident);
  const busy = pendingActionId !== null;
  const measured = isMeasuredScan(incident);
  const area = incidentArea(incident);
  const sar = incident.sarOverlayBase64 ?? incident.sarImageBase64;
  const stage = decisionStage(incident);
  const stepIndex = STEP_OF[stage];
  const heading = incidentHeading(incident);

  const run = async (action: DecisionAction) => {
    setMessage(null);
    setRunning(action);
    const result = await applyHumanAction({ incidentId: incident.id, action, operatorName: user?.name || "Operator" });
    setRunning(null);
    if (!result.ok) setMessage({ id: incident.id, tone: "error", text: result.error || d.decisionFailed });
    else setMessage({ id: incident.id, tone: "ok", text: `${lang === "az" ? "Saxlanıldı" : "Saved"}: ${d.actions[action]}` });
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
      <header className={`detail-head detail-head--${incident.risk.toLowerCase()}`}>
        <button ref={backRef} type="button" className="link-back" onClick={onBack}><ArrowLeft size={14} aria-hidden="true" />{m.back}</button>
        <p className="mono-tag">{incident.displayId} · {heading.place}</p>
        <h2 id="detail-title">{heading.title}</h2>
        <p className="detail-sub"><RiskBadge risk={incident.risk} /><StatusBadge status={incident.status} /></p>
        {stepIndex >= 0 ? (
          <ol className="stepper" aria-label={lang === "az" ? "Qərar mərhələləri" : "Decision progress"}>
            {STEPS.map((step, i) => (
              <li key={step} data-state={i < stepIndex ? "done" : i === stepIndex ? "current" : "todo"} aria-current={i === stepIndex ? "step" : undefined}>
                <span aria-hidden="true">{i < stepIndex ? <Check size={11} strokeWidth={3} /> : i + 1}</span>{t.response.stages[step]}
                {i < stepIndex && <span className="sr-only">{lang === "az" ? " (tamamlanıb)" : " (done)"}</span>}
              </li>
            ))}
          </ol>
        ) : null}
        <p className="detail-next">{stage === "rejected" ? d.stage.rejected : t.response.next[stage]}</p>
      </header>

      {/* Focusable so keyboard users can scroll it even when it has no buttons (viewers). */}
      <div className="side-scroll detail-body" role="region" aria-labelledby="detail-title" tabIndex={0}>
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

        {canAct && !actions.length && <p className="detail-viewonly">{m.noActions}</p>}
        <p className={message?.tone === "error" ? "detail-msg detail-msg--error" : "detail-msg"} role="status" aria-live="polite">
          {running ? d.savingDecision : message?.id === incident.id ? message.text : ""}
        </p>
        {canAct ? (
          <div className="detail-actions" role="group" aria-label={d.nextDecision}>
            {actions.map((action, i) => (
              <Button
                key={action}
                variant={i === 0 ? "primary" : action === "reject" ? "danger" : undefined}
                disabled={busy && running !== action}
                busy={running === action || (pendingActionId === incident.id && running === null && i === 0)}
                data-action={action}
                onClick={() => void run(action)}
              >{d.actions[action]}</Button>
            ))}
            <Button variant="ghost" onClick={() => void createReport()} busy={reporting}><FileDown size={14} aria-hidden="true" />{m.createReport}</Button>
          </div>
        ) : <p className="detail-viewonly">{d.viewOnlyAccess}</p>}
      </div>
    </article>
  );
}
