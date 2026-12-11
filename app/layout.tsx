import type { Metadata } from "next";
import { Inter } from "next/font/google";
import "./globals.css";
import "leaflet/dist/leaflet.css";
import "./brand.css";
import "./workspace.css";
import "./ops.css";
import "./sea-breeze.css";
import "./detections.css";
import { IncidentStoreProvider } from "@/lib/incident-store";
import { NO_FLASH_THEME_SCRIPT } from "@/lib/theme";
import { SessionProvider } from "@/lib/session";
import ClientPreferences from "@/components/ui/ClientPreferences";

// One UI typeface. latin-ext carries Azerbaijani letters such as "ə".
// (PDF exports keep embedding the local IBM Plex files, see lib/pdf.ts.)
const inter = Inter({ subsets: ["latin", "latin-ext"], variable: "--font-ui", display: "swap" });

// Absolute base for Open Graph image URLs: the Vercel production domain when deployed, localhost otherwise.
const siteUrl = process.env.VERCEL_PROJECT_PRODUCTION_URL
  ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`
  : "http://localhost:3000";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: "SeaSentry — Satellite & AI Oil Spill Intelligence",
  description:
    "SeaSentry detects potential oil spills on the Caspian Sea using satellite SAR imagery, analyzes them with AI, and supports human review, response, and cleanup.",
  keywords: [
    "oil spill detection",
    "Caspian Sea",
    "satellite AI",
    "Sentinel-1",
    "SAR",
    "maritime intelligence",
    "SeaSentry",
  ],
  icons: {
    icon: "/brand/seasentry-logo.jpg",
    apple: "/brand/seasentry-logo.jpg",
  },
  openGraph: {
    title: "SeaSentry Dashboard",
    description:
      "Caspian Sea oil spill intelligence — satellite detection, AI analysis, and operator response.",
    type: "website",
    images: [{ url: "/brand/seasentry-logo.jpg", width: 1924, height: 1924, alt: "SeaSentry" }],
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en" className={inter.variable} suppressHydrationWarning>
      <head>
        {/* Applies the saved (or OS-preferred) theme before first paint,
            so there's no flash of the wrong theme on load. */}
        <script dangerouslySetInnerHTML={{ __html: NO_FLASH_THEME_SCRIPT }} />
      </head>
      <body>
        <ClientPreferences />
        <SessionProvider>
          <IncidentStoreProvider>{children}</IncidentStoreProvider>
        </SessionProvider>
      </body>
    </html>
  );
}
