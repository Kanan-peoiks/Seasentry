"use client";

import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from "react";
import Image from "next/image";
import { ArrowUpRight, Check, Eye, FileCheck2, Satellite, ShieldCheck, X } from "lucide-react";
import styles from "./landing.module.css";
import RevealHeading from "./RevealHeading";
import { useReveal, useTilt } from "./useReveal";
import { SAR_H, SAR_W, SPILL_1, SPILL_2, toPath } from "./storyImagery";

const copy = {
  en: {
    title: "An observation becomes a decision.",
    body: "SeaSentry connects what the satellite sees with what your team needs to do next.",
    evidence: {
      tag: "Satellite evidence", title: "See the evidence clearly",
      body: "Inspect Sentinel-1 radar imagery, compare the original with the detection overlay, and understand the measured signals.",
      original: "Original imagery", overlay: "Detection overlay", slider: "Compare original imagery and detection overlay",
      credit: "Real radar image: TerraSAR-X, Montara spill, Timor Sea, 2009 · © DLR, CC BY 3.0. Outline drawn for illustration.",
    },
    human: {
      tag: "Specialist review", title: "Keep the decision human",
      body: "Confirm, reject or escalate a possible spill. A specialist reviews the evidence before an operational decision.",
      event: "Possible surface anomaly", pending: "Awaiting specialist", actions: ["Confirm", "Reject", "Escalate"],
    },
    response: {
      tag: "Response planning", title: "Make the next step practical",
      body: "Estimate cleanup requirements, follow an incident through resolution, and create a report your team can share.",
      stages: ["Review", "Confirmed", "Cleanup", "Resolved"],
    },
  },
  az: {
    title: "Müşahidə qərara çevrilir.",
    body: "SeaSentry peykin gördüklərini komandanın növbəti addımı ilə əlaqələndirir.",
    evidence: {
      tag: "Peyk sübutları", title: "Sübutları aydın gör",
      body: "Sentinel-1 radar təsvirlərini yoxla, orijinalı aşkarlama qatı ilə müqayisə et və ölçülmüş göstəriciləri anla.",
      original: "Orijinal təsvir", overlay: "Aşkarlama qatı", slider: "Orijinal təsviri aşkarlama qatı ilə müqayisə et",
      credit: "Real radar təsviri: TerraSAR-X, Montara sızması, Timor dənizi, 2009 · © DLR, CC BY 3.0. Kontur illüstrasiya üçün çəkilib.",
    },
    human: {
      tag: "Mütəxəssis baxışı", title: "Qərarı insana saxla",
      body: "Mümkün sızmanı təsdiq et, rədd et və ya eskalasiya et. Əməliyyat qərarından əvvəl mütəxəssis sübutlara baxır.",
      event: "Mümkün səth anomaliyası", pending: "Mütəxəssis gözlənilir", actions: ["Təsdiq et", "Rədd et", "Eskalasiya et"],
    },
    response: {
      tag: "Cavab tədbiri", title: "Növbəti addımı planlaşdır",
      body: "Təmizləmə tələblərini hesabla, hadisəni həllinə qədər izlə və komandanla paylaşmaq üçün hesabat yarat.",
      stages: ["Baxış", "Təsdiqlənib", "Təmizləmə", "Həll edilib"],
    },
  },
};

type Copy = (typeof copy)["en"];

function TiltCard({ className, children }: { className: string; children: ReactNode }) {
  const ref = useTilt<HTMLElement>(5);
  return (
    <article ref={ref} className={`${styles.card} ${className}`}>
      {children}
      <span className={styles.glare} aria-hidden="true" />
    </article>
  );
}

/** Same image, before and after detection. Drag (or use the arrow keys) to move the divider. */
function SarCompare({ c }: { c: Copy["evidence"] }) {
  const [pos, setPos] = useState(50);
  const frameRef = useRef<HTMLDivElement>(null);
  const touched = useRef(false);

  // One gentle sweep the first time the image comes into view, so it reads as a slider.
  useEffect(() => {
    const el = frameRef.current;
    if (!el || typeof IntersectionObserver === "undefined") return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const io = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;
      io.disconnect();
      const start = performance.now();
      const ease = (k: number) => 1 - Math.pow(1 - k, 3);
      const tick = (now: number) => {
        if (touched.current) return;
        const k = Math.min(1, (now - start) / 1900);
        const v = k < 0.42 ? 50 + 30 * ease(k / 0.42) : 80 - 42 * ease((k - 0.42) / 0.58);
        setPos(Math.round(v));
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, { threshold: 0.65 });
    io.observe(el);
    return () => { io.disconnect(); cancelAnimationFrame(raf); };
  }, []);

  const stop = () => { touched.current = true; };
  return (
    <figure className={styles.compare}>
      <div ref={frameRef} className={styles.compareFrame} style={{ "--pos": `${pos}%` } as CSSProperties}>
        <Image src="/story/montara-sar.webp" alt="" fill sizes="(max-width: 900px) 100vw, 720px" className={styles.radarPhoto} />
        <div className={styles.compareTop} aria-hidden="true">
          <Image src="/story/montara-sar.webp" alt="" fill sizes="(max-width: 900px) 100vw, 720px" className={`${styles.radarPhoto} ${styles.radarProcessed}`} />
          <svg className={styles.radarMask} viewBox={`0 0 ${SAR_W} ${SAR_H}`} preserveAspectRatio="xMidYMid slice"><path d={toPath(SPILL_1)} /><path d={toPath(SPILL_2)} /></svg>
        </div>
        <span className={styles.compareLine} aria-hidden="true"><i /></span>
        <span className={`${styles.compareTag} ${styles.compareTagStart}`} aria-hidden="true">{c.original}</span>
        <span className={`${styles.compareTag} ${styles.compareTagEnd}`} aria-hidden="true">{c.overlay}</span>
        <input
          type="range" min={0} max={100} step={1} value={pos}
          onChange={(e) => { stop(); setPos(Number(e.target.value)); }}
          onPointerDown={stop} onKeyDown={stop}
          aria-label={c.slider}
          aria-valuetext={`${c.original} ${pos}%, ${c.overlay} ${100 - pos}%`}
        />
      </div>
      <figcaption className={styles.radarCredit}>{c.credit}</figcaption>
    </figure>
  );
}

export default function CapabilitiesSection({ lang }: { lang: "en" | "az" }) {
  const c = copy[lang];
  const gridRef = useReveal<HTMLDivElement>();
  return (
    <section id="capabilities" className={styles.section}>
      <div className={styles.sectionHeading}><RevealHeading text={c.title} /><p>{c.body}</p></div>
      <div ref={gridRef} className={`${styles.bento} ${styles.stagger}`}>
        <div className={styles.bentoMain}>
          <TiltCard className={styles.evidenceCard}>
            <p className={styles.featureTag}><Satellite size={17} aria-hidden="true" />{c.evidence.tag}</p>
            <h3>{c.evidence.title}</h3>
            <p className={styles.cardBody}>{c.evidence.body}</p>
            <SarCompare c={c.evidence} />
          </TiltCard>
        </div>

        <div>
          <TiltCard className={styles.humanCard}>
            <p className={styles.featureTag}><ShieldCheck size={17} aria-hidden="true" />{c.human.tag}</p>
            <h3>{c.human.title}</h3>
            <p className={styles.cardBody}>{c.human.body}</p>
            <div className={styles.reviewMock} aria-hidden="true">
              <div className={styles.reviewHead}><span className={styles.liveDot} /><strong>{c.human.event}</strong><em><Eye size={13} />{c.human.pending}</em></div>
              <div className={styles.reviewActions}>
                <span data-kind="confirm"><Check size={14} />{c.human.actions[0]}</span>
                <span><X size={14} />{c.human.actions[1]}</span>
                <span><ArrowUpRight size={14} />{c.human.actions[2]}</span>
              </div>
            </div>
          </TiltCard>
        </div>

        <div>
          <TiltCard className={styles.responseCard}>
            <p className={styles.featureTag}><FileCheck2 size={17} aria-hidden="true" />{c.response.tag}</p>
            <h3>{c.response.title}</h3>
            <p className={styles.cardBody}>{c.response.body}</p>
            <div className={styles.stageMock} aria-hidden="true">
              <div className={styles.stageBar}><i /></div>
              <ol>
                {c.response.stages.map((stage, i) => (
                  <li key={stage} data-state={i < 2 ? "done" : i === 2 ? "now" : "next"}>
                    <span>{i < 2 ? <Check size={11} strokeWidth={3} /> : i + 1}</span>{stage}
                  </li>
                ))}
              </ol>
            </div>
          </TiltCard>
        </div>
      </div>
    </section>
  );
}
