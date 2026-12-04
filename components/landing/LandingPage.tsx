"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowDown, ArrowRight, Brain, Check, Droplets, Eye, FileCheck2, LoaderCircle, Menu, Satellite, ShieldCheck, X } from "lucide-react";
import { loginAsDemo } from "@/lib/auth";
import { useSession } from "@/lib/session";
import { useLanguage } from "@/lib/useLanguage";
import Brand from "@/components/Brand";
import ThemeToggle from "@/components/ui/ThemeToggle";
import LanguageToggle from "@/components/ui/LanguageToggle";
import SatelliteScene from "./SatelliteScene";
import InfoSection from "./InfoSection";
import CinematicStory, { useCinematicEligible } from "./CinematicStory";
import { SAR_H, SAR_W, SPILL_1, SPILL_2, toPath } from "./storyImagery";
import styles from "./landing.module.css";
import RevealHeading from "./RevealHeading";

const copy = {
  en: {
    territory: "A clearer view of the Caspian",
    headline: ["Protecting Our Oceans", "From Space"],
    subtitle: "Advanced satellite intelligence for detecting, analyzing, and responding to marine oil spills.", heroPrimary: "Explore Platform", heroSecondary: "Discover How It Works", launch: "Launch Platform",
    explore: "Explore the workspace", info: "Contact us", workflow: "How it works", capabilities: "Capabilities", demoNote: "Guest access. No signup. Read-only demo.", humanNote: "Technology detects. People decide.",
    signal: "An observation becomes a decision.", signalBody: "SeaSentry connects what the satellite sees with what your team needs to do next.",
    satelliteTitle: "See the evidence clearly", satelliteBody: "Inspect Sentinel-1 radar imagery, compare the original with the detection overlay, and understand the measured signals.", satelliteTag: "Satellite evidence", original: "Original imagery", overlay: "Detection overlay", radarCredit: "Real radar image: TerraSAR-X, Montara spill, Timor Sea, 2009 · © DLR, CC BY 3.0. Outline drawn for illustration.",
    humanTitle: "Keep the decision human", humanBody: "Confirm, reject or escalate a possible spill. A specialist reviews the evidence before an operational decision.", humanTag: "Specialist review",
    responseTitle: "Make the next step practical", responseBody: "Estimate cleanup requirements, follow an incident through resolution, and create a report your team can share.", responseTag: "Response planning",
    stagesTitle: "One signal. A clear path forward.", stagesBody: "A continuous workflow from first observation to a documented response.",
    stages: [["Detect", "Scan a location or report an observation."], ["Analyze", "Inspect the imagery, measured signals and context."], ["Decide", "A specialist reviews the available evidence."], ["Respond", "Plan requirements and document the outcome."]],
    workspaceTitle: "The sea, the signals, the whole picture.", workspaceBody: "A map-first workspace puts the coastline, incident queue and local conditions together. Move from the regional overview to the evidence behind a single observation.",
    preview: "Real screenshots from the SeaSentry operator dashboard", shotOverview: "SeaSentry dashboard: Caspian Sea map with Sentinel-1 radar imagery and the incident queue", shotIncident: "SeaSentry incident view: a possible spill off the Sangachal coast with its details", monitor: "Monitoring map", queue: "Review queue", review: "Specialist review required", event: "Possible surface anomaly", pending: "Awaiting specialist", context: "Local conditions", observation: "Observation details", source: "Sentinel-1 radar imagery", mapLabel: "Illustrative Caspian monitoring map with two observations near Baku and Sangachal",
    ready: "A better view. A clearer response.", readyBody: "Open the demo workspace and follow an observation from first signal to a human decision.",
    footer: "Caspian Sea oil-spill intelligence", about: "About SeaSentry", menu: "Open navigation", closeMenu: "Close navigation", loading: "Opening workspace…", baku: "Baku", sea: "Caspian Sea", sangachal: "Sangachal coast", corridor: "Baku corridor", skip: "Skip to content", nav: "Main navigation", footerNav: "Footer navigation",
  },
  az: {
    territory: "Xəzərə daha aydın baxış",
    headline: ["Okeanlarımızı", "Kosmosdan qoruyuruq"],
    subtitle: "Dəniz neft sızmalarını aşkarlamaq, təhlil etmək və onlara cavab vermək üçün qabaqcıl peyk intellekti.", heroPrimary: "Platformanı kəşf et", heroSecondary: "Necə işlədiyini kəşf et", launch: "Platformanı aç",
    explore: "İş sahəsini aç", info: "Əlaqə", workflow: "Necə işləyir", capabilities: "İmkanlar", demoNote: "Qonaq girişi. Qeydiyyatsız. Baxış rejimi.", humanNote: "Texnologiya aşkarlayır. İnsan qərar verir.",
    signal: "Müşahidə qərara çevrilir.", signalBody: "SeaSentry peykin gördüklərini komandanın növbəti addımı ilə əlaqələndirir.",
    satelliteTitle: "Sübutları aydın gör", satelliteBody: "Sentinel-1 radar təsvirlərini yoxla, orijinalı aşkarlama qatı ilə müqayisə et və ölçülmüş göstəriciləri anla.", satelliteTag: "Peyk sübutları", original: "Orijinal təsvir", overlay: "Aşkarlama qatı", radarCredit: "Real radar təsviri: TerraSAR-X, Montara sızması, Timor dənizi, 2009 · © DLR, CC BY 3.0. Kontur illüstrasiya üçün çəkilib.",
    humanTitle: "Qərarı insana saxla", humanBody: "Mümkün sızmanı təsdiq et, rədd et və ya eskalasiya et. Əməliyyat qərarından əvvəl mütəxəssis sübutlara baxır.", humanTag: "Mütəxəssis baxışı",
    responseTitle: "Növbəti addımı planlaşdır", responseBody: "Təmizləmə tələblərini hesabla, hadisəni həllinə qədər izlə və komandanla paylaşmaq üçün hesabat yarat.", responseTag: "Cavab tədbiri",
    stagesTitle: "Bir siqnal. Aydın növbəti addım.", stagesBody: "İlk müşahidədən sənədləşdirilmiş cavab tədbirinə qədər davamlı iş axını.",
    stages: [["Aşkarlama", "Məkanı skan et və ya müşahidəni bildir."], ["Təhlil", "Təsvirə, ölçülmüş göstəricilərə və şəraitə bax."], ["Qərar", "Mütəxəssis mövcud sübutları yoxlayır."], ["Cavab", "Tələbləri planlaşdır və nəticəni sənədləşdir."]],
    workspaceTitle: "Dəniz, siqnallar və tam mənzərə.", workspaceBody: "Xəritə əsaslı iş sahəsi sahili, hadisə növbəsini və yerli şəraiti birləşdirir. Regional görünüşdən tək bir müşahidənin arxasındakı sübutlara keç.",
    preview: "SeaSentry operator panelindən real ekran görüntüləri", shotOverview: "SeaSentry paneli: Sentinel-1 radar təsvirləri ilə Xəzər xəritəsi və hadisə növbəsi", shotIncident: "SeaSentry hadisə görünüşü: Səngəçal sahili yaxınlığında mümkün sızma və onun məlumatları", monitor: "Monitorinq xəritəsi", queue: "Baxış növbəsi", review: "Mütəxəssis baxışı tələb olunur", event: "Mümkün səth anomaliyası", pending: "Mütəxəssis gözlənilir", context: "Yerli şərait", observation: "Müşahidə məlumatları", source: "Sentinel-1 radar təsvirləri", mapLabel: "Bakı və Səngəçal yaxınlığında iki müşahidə olan illüstrativ Xəzər monitorinq xəritəsi",
    ready: "Daha aydın baxış. Dəqiq cavab.", readyBody: "Demo iş sahəsini aç və müşahidəni ilk siqnaldan insan qərarına qədər izlə.",
    footer: "Xəzər dənizində neft sızması monitorinqi", about: "SeaSentry haqqında", menu: "Naviqasiyanı aç", closeMenu: "Naviqasiyanı bağla", loading: "İş sahəsi açılır…", baku: "Bakı", sea: "Xəzər dənizi", sangachal: "Səngəçal sahili", corridor: "Bakı dəhlizi", skip: "Məzmuna keç", nav: "Əsas naviqasiya", footerNav: "Alt naviqasiya",
  },
};

/** Real screenshots of the operator dashboard (public/landing). Refresh them with `npm run shots`. */
function WorkspacePreview({ lang }: { lang: "en" | "az" }) {
  const c = copy[lang];
  const ref = useRef<HTMLDivElement>(null);
  const [shown, setShown] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([entry]) => { if (entry.isIntersecting) { setShown(true); io.disconnect(); } }, { threshold: 0.25 });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <div ref={ref} className={styles.shots} data-shown={shown}>
    <figure className={styles.shotMain}>
      <div className={styles.shotBar} aria-hidden="true"><i /><i /><i /><span>seasentry.space/dashboard</span></div>
      <Image src="/landing/dashboard-overview.webp" alt={c.shotOverview} width={1568} height={767} sizes="(max-width: 900px) 100vw, 1100px" className={styles.shotImg} />
    </figure>
    <figure className={styles.shotDetail}>
      <Image src="/landing/dashboard-incident.webp" alt={c.shotIncident} width={1568} height={767} sizes="(max-width: 700px) 190vw, (max-width: 900px) 140vw, 1600px" className={styles.shotImg} />
    </figure>
    <p className={styles.shotCaption}><span>{c.monitor}</span>{c.preview}</p>
  </div>;
}

export default function LandingPage() {
  const router = useRouter();
  const { lang, t } = useLanguage();
  const { acceptUser } = useSession();
  const c = copy[lang];
  const [menu, setMenu] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const menuButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!menu) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setMenu(false); menuButtonRef.current?.focus(); }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [menu]);

  const openDemo = async () => {
    if (busy) return;
    setError(null);
    setBusy(true);
    try {
      const result = await loginAsDemo();
      if (result.ok) { acceptUser(result.user); router.push("/dashboard"); return; }
      setError(t.auth.demoFailed);
    } catch { setError(t.auth.demoFailed); }
    setBusy(false);
  };

  const story = useCinematicEligible();
  const demoButton = (label: string) => <button type="button" className={styles.primary} onClick={openDemo} disabled={busy} aria-busy={busy} aria-describedby={error ? "landing-demo-error" : undefined}>{busy ? <LoaderCircle className="spinner" size={18} aria-hidden="true" /> : null}<span>{busy ? c.loading : label}</span><ArrowRight size={18} aria-hidden="true" /></button>;

  const heroCopy = <div className={styles.heroCopy}>
    <p className={styles.territory}><span />{c.territory}</p>
    <h1>{c.headline[0]}<br />{c.headline[1]}</h1>
    <p className={styles.heroSub}>{c.subtitle}</p>
    <div className={styles.heroActions}>{demoButton(c.heroPrimary)}<a className={styles.secondary} href="#workflow">{c.heroSecondary}<ArrowDown size={16} aria-hidden="true" /></a></div>
    <p className={styles.demoNote}>{c.demoNote}</p>
    {error && <p id="landing-demo-error" className={styles.demoError} role="alert">{error}</p>}
    <div className={styles.humanPromise}><ShieldCheck size={20} strokeWidth={1.6} aria-hidden="true" /><span>{c.humanNote}</span></div>
  </div>;
  const signalStrip = <div className={styles.signalStrip}><span><Satellite size={18} aria-hidden="true" />Sentinel-1 SAR</span><span><Brain size={18} aria-hidden="true" />{lang === "az" ? "Sübut əsaslı təhlil" : "Evidence-led analysis"}</span><span><ShieldCheck size={18} aria-hidden="true" />{lang === "az" ? "İnsan nəzarəti" : "Human oversight"}</span><span><Droplets size={18} aria-hidden="true" />{c.responseTag}</span></div>;
  const staticHero = <section className={styles.hero}>
    <div className={styles.heroInner}>{heroCopy}<SatelliteScene lang={lang} /></div>
    {signalStrip}
  </section>;

  return <div className={styles.page}>
    <a href="#landing-content" className="skip-link">{c.skip}</a>
    <header className={styles.header}>
      <div className={styles.navInner}>
        <Link href="/" className={styles.brandLink} aria-label="SeaSentry"><Brand variant="landing" /></Link>
        <nav className={styles.desktopNav} aria-label={c.nav}><a href="#capabilities">{c.capabilities}</a><a href="#workflow">{c.workflow}</a><a href="#contact">{c.info}</a><a href="https://seasentryinfo.vercel.app" target="_blank" rel="noreferrer">{t.nav.about}</a></nav>
        <div className={styles.navActions}><LanguageToggle size={40} /><ThemeToggle size={40} /><button type="button" className={styles.launchNav} onClick={openDemo} disabled={busy}>{c.launch}<ArrowRight size={15} aria-hidden="true" /></button><Link className={styles.signIn} href="/login">{t.nav.login}<ArrowRight size={15} aria-hidden="true" /></Link><button ref={menuButtonRef} type="button" className={styles.menuButton} aria-expanded={menu} aria-controls="landing-nav" aria-label={menu ? c.closeMenu : c.menu} onClick={() => setMenu(!menu)}>{menu ? <X size={21} aria-hidden="true" /> : <Menu size={21} aria-hidden="true" />}</button></div>
      </div>
      {menu && <nav id="landing-nav" className={styles.mobileNav} aria-label={c.nav}><a href="#capabilities" onClick={() => setMenu(false)}>{c.capabilities}</a><a href="#workflow" onClick={() => setMenu(false)}>{c.workflow}</a><a href="#contact" onClick={() => setMenu(false)}>{c.info}</a><a href="https://seasentryinfo.vercel.app" target="_blank" rel="noreferrer">{c.about}</a><Link href="/login">{t.nav.login}</Link><Link href="/register">{t.nav.register}</Link></nav>}
    </header>
    <main id="landing-content">
      {story ? <>
        <CinematicStory lang={lang} hero={heroCopy} fallback={staticHero} onLaunch={openDemo} busy={busy} error={error} loadingLabel={c.loading} />
        <div className={styles.hero}>{signalStrip}</div>
      </> : staticHero}

      <section id="capabilities" className={styles.section}>
        <div className={styles.sectionHeading}><RevealHeading text={c.signal} /><p>{c.signalBody}</p></div>
        <div className={styles.features}>
          <article className={styles.evidenceFeature}>
            <div className={styles.featureTag}><Satellite size={18} aria-hidden="true" />{c.satelliteTag}</div>
            <div className={styles.evidenceVisual} aria-hidden="true">
              <div className={styles.radarImage}><Image src="/story/montara-sar.webp" alt="" fill sizes="(max-width: 700px) 50vw, 340px" className={styles.radarPhoto} /><span className={styles.imageCaption}>{c.original}</span></div>
              <div className={styles.radarImage}>
                <Image src="/story/montara-sar.webp" alt="" fill sizes="(max-width: 700px) 50vw, 340px" className={styles.radarPhoto} />
                <svg className={styles.radarMask} viewBox={`0 0 ${SAR_W} ${SAR_H}`} preserveAspectRatio="xMidYMid slice"><path d={toPath(SPILL_1)} /><path d={toPath(SPILL_2)} /></svg>
                <span className={styles.imageCaption}>{c.overlay}</span>
              </div>
              <div className={styles.compareIcon}><ArrowRight size={18} /></div>
            </div>
            <p className={styles.radarCredit}>{c.radarCredit}</p>
            <h3>{c.satelliteTitle}</h3><p>{c.satelliteBody}</p>
          </article>
          <div className={styles.decisionFeatures}>
            <article className={styles.humanFeature}><div className={styles.featureTag}><ShieldCheck size={18} aria-hidden="true" />{c.humanTag}</div><h3>{c.humanTitle}</h3><p>{c.humanBody}</p><div className={styles.reviewIllustration}><span><Eye size={17} aria-hidden="true" />{c.review}</span><Check size={17} aria-hidden="true" /></div></article>
            <article className={styles.responseFeature}><div className={styles.featureTag}><FileCheck2 size={18} aria-hidden="true" />{c.responseTag}</div><h3>{c.responseTitle}</h3><p>{c.responseBody}</p></article>
          </div>
        </div>
      </section>

      <section id="workflow" className={`${styles.section} ${styles.workflow}`}>
        <div className={styles.sectionHeading}><RevealHeading text={c.stagesTitle} /><p>{c.stagesBody}</p></div>
        <ol className={styles.steps}>{c.stages.map(([title, body], index) => { const Icon = [Satellite, Brain, ShieldCheck, Droplets][index]; return <li key={title}><div className={styles.stepTop}><span>{String(index + 1).padStart(2, "0")}</span><Icon size={25} strokeWidth={1.5} aria-hidden="true" /></div><h3>{title}</h3><p>{body}</p></li>; })}</ol>
      </section>

      <section className={`${styles.section} ${styles.workspace}`}>
        <div className={styles.workspaceHeading}><div><RevealHeading text={c.workspaceTitle} /><p>{c.workspaceBody}</p></div><button type="button" className={styles.workspaceLink} disabled={busy} onClick={openDemo}>{c.explore}<ArrowRight size={18} aria-hidden="true" /></button></div>
        <WorkspacePreview lang={lang} />
      </section>

      <InfoSection lang={lang} />

      <section className={styles.finalCta}><div className={styles.finalCtaInner}><div><p className={styles.finalPromise}><ShieldCheck size={17} aria-hidden="true" />{c.humanNote}</p><RevealHeading text={c.ready} /><p className={styles.finalBody}>{c.readyBody}</p></div><div className={styles.finalActions}>{demoButton(c.launch)}<Link className={styles.registerLink} href="/register">{t.auth.createAccount}<ArrowRight size={15} aria-hidden="true" /></Link></div></div></section>
    </main>
    <footer className={styles.footer}><div><Link href="/" className={styles.footerBrand} aria-label="SeaSentry"><Brand variant="default" /></Link><p>{c.footer}</p></div><nav aria-label={c.footerNav}><a href="#contact">{c.info}</a><a href="https://seasentryinfo.vercel.app" target="_blank" rel="noreferrer">{c.about}</a><Link href="/login">{t.nav.login}</Link><Link href="/register">{t.nav.register}</Link></nav></footer>
  </div>;
}
