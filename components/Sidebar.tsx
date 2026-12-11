"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronsLeft, ChevronsRight, FileBarChart, List, Map, ScanSearch, Settings } from "lucide-react";
import { NAV_ROUTES, type NavId } from "@/lib/nav";
import { useLanguage } from "@/lib/useLanguage";

const NAV: { id: NavId; label: "map" | "detections" | "incidents" | "reports" | "settings"; icon: React.ElementType }[] = [
  { id: "dashboard", label: "map", icon: Map },
  { id: "detections", label: "detections", icon: ScanSearch },
  { id: "incidents", label: "incidents", icon: List },
  { id: "reports", label: "reports", icon: FileBarChart },
  { id: "settings", label: "settings", icon: Settings },
];

type Props = {
  active?: NavId;
  /** Desktop rail collapsed to icons only. Ignored inside the mobile drawer. */
  collapsed?: boolean;
  onToggleCollapsed?: () => void;
  onNavigate?: () => void;
  id?: string;
};

export function WorkspaceNav({ active, collapsed = false, onToggleCollapsed, onNavigate, id }: Props) {
  const pathname = usePathname();
  const { t } = useLanguage();
  return (
    <nav id={id} className={`workspace-nav${collapsed ? " workspace-nav--collapsed" : ""}`} aria-label={t.sidebar.navigation}>
      <ul>
        {NAV.map((item) => {
          const href = NAV_ROUTES[item.id];
          const isActive = active === item.id || pathname === href || pathname.startsWith(`${href}/`);
          const label = t.sidebar[item.label];
          const Icon = item.icon;
          return (
            <li key={item.id}>
              <Link href={href} className="workspace-nav-link" aria-current={isActive ? "page" : undefined} title={collapsed ? label : undefined} onClick={onNavigate}>
                <Icon size={18} strokeWidth={1.8} aria-hidden="true" />
                <span className={collapsed ? "sr-only" : undefined}>{label}</span>
              </Link>
            </li>
          );
        })}
      </ul>
      {onToggleCollapsed && (
        <button type="button" className="workspace-nav-collapse" onClick={onToggleCollapsed} aria-expanded={!collapsed} aria-controls={id} title={collapsed ? t.sidebar.expand : t.sidebar.collapse}>
          {collapsed ? <ChevronsRight size={16} aria-hidden="true" /> : <ChevronsLeft size={16} aria-hidden="true" />}
          <span className={collapsed ? "sr-only" : undefined}>{collapsed ? t.sidebar.expand : t.sidebar.collapse}</span>
        </button>
      )}
    </nav>
  );
}

export default function Sidebar(props: Props) {
  return (
    <aside className={`workspace-sidebar${props.collapsed ? " workspace-sidebar--collapsed" : ""}`}>
      <WorkspaceNav {...props} id="workspace-nav" />
    </aside>
  );
}
