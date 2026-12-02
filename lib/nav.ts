export type NavId = "dashboard" | "incidents" | "reports" | "settings" | "admin";

export const NAV_ROUTES: Record<NavId, string> = {
  dashboard: "/dashboard",
  incidents: "/incidents",
  reports: "/reports",
  settings: "/settings",
  admin: "/admin",
};
