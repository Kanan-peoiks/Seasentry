export type NavId = "dashboard" | "detections" | "incidents" | "reports" | "settings" | "admin";

export const NAV_ROUTES: Record<NavId, string> = {
  dashboard: "/dashboard",
  detections: "/detections",
  incidents: "/incidents",
  reports: "/reports",
  settings: "/settings",
  admin: "/admin",
};
