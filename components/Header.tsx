"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { ChevronDown, FlaskConical, Menu, Satellite, X } from "lucide-react";
import Brand from "@/components/Brand";
import { useIncidentStore } from "@/lib/incident-store";
import ThemeToggle from "@/components/ui/ThemeToggle";
import LanguageToggle from "@/components/ui/LanguageToggle";
import { useLanguage } from "@/lib/useLanguage";
import { formatPassUtc, usePasses } from "@/lib/usePasses";

type Props = {
  onLogout?: () => void;
  onMenuClick?: () => void;
  menuExpanded?: boolean;
  signingOut?: boolean;
  userName?: string;
  userRole?: string;
  isAdmin?: boolean;
};

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0]?.toLocaleUpperCase()).join("") || "?";
}

/** The demo scenario is a client-only simulation. It is labelled as such and
 * never presented as a service-health indicator. */
function DemoScenarioControl() {
  const { hasLiveIncident, simulateLiveIncident, resolveLiveIncident } = useIncidentStore();
  const { t } = useLanguage();
  if (hasLiveIncident) {
    return (
      <div className="demo-control demo-control--active" role="group" aria-label={t.header.demoScenario}>
        <span className="demo-control-status"><span className="demo-control-dot" aria-hidden="true" />{t.header.demoActive}</span>
        <button type="button" className="demo-control-clear" onClick={resolveLiveIncident} title={t.header.markResolvedTitle}>
          <X size={14} aria-hidden="true" />{t.header.clearDemo}
        </button>
      </div>
    );
  }
  return (
    <button type="button" className="demo-control" onClick={simulateLiveIncident} title={t.header.simulateLiveIncident}>
      <FlaskConical size={14} aria-hidden="true" /><span>{t.header.demoScenario}</span>
    </button>
  );
}

function LastPass() {
  const { t, lang } = useLanguage();
  const passes = usePasses(7);
  const newest = passes.state === "ok" ? passes.passes[passes.passes.length - 1] : undefined;
  if (!newest) return null;
  return (
    <span className="workspace-pass" title={t.header.lastPassLabel}>
      <span className="sr-only">{t.header.lastPassLabel}: </span>
      <Satellite size={14} aria-hidden="true" />
      <strong translate="no">Sentinel-1</strong>
      <time dateTime={newest}>{formatPassUtc(newest, lang)}</time>
    </span>
  );
}

function UserMenu({ userName, userRole, isAdmin, onLogout, signingOut }: Pick<Props, "userName" | "userRole" | "isAdmin" | "onLogout" | "signingOut">) {
  const { t } = useLanguage();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [open]);
  return (
    <div className="user-menu" ref={ref}>
      <button type="button" className="user-menu-button" aria-expanded={open} aria-controls="user-menu-list" onClick={() => setOpen((v) => !v)}>
        <span className="workspace-avatar" aria-hidden="true">{initials(userName ?? "")}</span>
        <span className="user-menu-name">{userName}</span>
        <span className="sr-only">{t.header.userMenu}</span>
        <ChevronDown size={14} aria-hidden="true" />
      </button>
      {open && (
        <div id="user-menu-list" className="user-menu-list">
          <p className="user-menu-who"><strong>{userName}</strong><span>{userRole}</span></p>
          <Link href="/settings" onClick={() => setOpen(false)}>{t.sidebar.settings}</Link>
          {isAdmin && <Link href="/admin" onClick={() => setOpen(false)}>{t.sidebar.admin}</Link>}
          {onLogout && <button type="button" onClick={onLogout} disabled={signingOut} aria-busy={signingOut || undefined}>{t.header.signOut}</button>}
        </div>
      )}
    </div>
  );
}

export default function Header({ onLogout, onMenuClick, menuExpanded, signingOut, userName = "", userRole = "", isAdmin = false }: Props) {
  const { t } = useLanguage();
  return (
    <header className="workspace-header">
      <div className="workspace-header-start">
        {onMenuClick && (
          <button type="button" className="ui-icon-button workspace-menu-button" aria-label={t.header.toggleNav} aria-expanded={menuExpanded} aria-controls="workspace-nav" onClick={onMenuClick}>
            <Menu size={18} aria-hidden="true" />
          </button>
        )}
        <Link href="/dashboard" className="workspace-brand" aria-label="SeaSentry">
          <Brand variant="compact" />
          <strong className="workspace-brand-name" translate="no">SeaSentry</strong>
        </Link>
        <LastPass />
      </div>
      <div className="workspace-header-actions">
        <DemoScenarioControl />
        <LanguageToggle size={36} />
        <ThemeToggle size={36} />
        {userName && <UserMenu userName={userName} userRole={userRole} isAdmin={isAdmin} onLogout={onLogout} signingOut={signingOut} />}
      </div>
    </header>
  );
}
