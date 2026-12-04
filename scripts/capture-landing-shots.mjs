// Refreshes the real dashboard screenshots used on the landing page.
//
//   npm run shots                         # from the live site
//   npm run shots -- http://localhost:3000  # from a local build
//
// Opens the guest demo, captures the map overview and one incident, and
// writes public/landing/dashboard-overview.webp and dashboard-incident.webp.
// Run it after every dashboard redesign so the landing page never shows an old UI.
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const base = (process.argv[2] || "https://seasentry.space").replace(/\/$/, "");
// fileURLToPath, not URL.pathname: the latter keeps %20 etc. and breaks on paths with spaces.
const out = fileURLToPath(new URL("../public/landing/", import.meta.url));
const W = 1568, H = 767;

let sharp;
try { sharp = (await import("sharp")).default; } catch {
  console.error("sharp is needed to write .webp files: npm i -D sharp");
  process.exit(1);
}

await mkdir(out, { recursive: true });
const browser = await chromium.launch();
const page = await browser.newPage({ viewport: { width: W, height: H }, deviceScaleFactor: 2 });

await page.goto(`${base}/`);
const demo = await page.request.post(`${base}/api/auth/demo`);
if (!demo.ok()) throw new Error(`Demo sign-in failed: HTTP ${demo.status()}`);

const save = async (name) => {
  const png = await page.screenshot();
  await sharp(png).resize(W * 1.5).webp({ quality: 84 }).toFile(`${out}/${name}.webp`);
  console.log(`wrote public/landing/${name}.webp`);
};

await page.goto(`${base}/dashboard`, { waitUntil: "networkidle", timeout: 90_000 });
await page.locator(".incident-row").first().waitFor({ timeout: 60_000 });
await page.locator(".kpi").first().waitFor();
await page.waitForTimeout(4000); // map tiles and imagery
await page.mouse.move(W - 1, H - 1);
await save("dashboard-overview");

await page.locator(".incident-row").first().click();
await page.locator(".stepper, .detail-next").first().waitFor();
await page.waitForTimeout(4000);
await page.mouse.move(W - 1, H - 1);
await save("dashboard-incident");

await browser.close();
