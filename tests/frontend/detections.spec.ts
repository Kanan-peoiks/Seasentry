import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { authenticate, mockWorkspace } from "./fixtures";

const rows = (page: Page) => page.locator(".det-row");

test.describe("detections view", () => {
  test.beforeEach(async ({ page, context }) => {
    await authenticate(context);
    await mockWorkspace(page);
    await page.goto("/detections");
    await expect(rows(page)).toHaveCount(45);
  });

  test("shows the demo badge, header stats and a newest-first list", async ({ page }) => {
    await expect(page.locator(".demo-badge--map")).toHaveText(/demo data/i);
    const summary = page.getByRole("group", { name: "Summary" });
    await expect(summary).toContainText("40");
    await expect(summary).toContainText("5 look-alikes rejected");
    await expect(summary).toContainText("Neft Daslari (Oil Rocks)");

    const times = await page.locator(".det-row time").evaluateAll((els) => els.map((el) => Date.parse(el.getAttribute("datetime") ?? "")));
    expect(times).toEqual([...times].sort((a, b) => b - a));
  });

  test("filters by status, region and confidence", async ({ page }) => {
    await page.getByRole("button", { name: "Rejected", pressed: true }).click();
    await expect(rows(page)).toHaveCount(40);
    await page.getByLabel("Region").selectOption("Baku Bay");
    await expect(rows(page)).toHaveCount(3);
    await page.getByRole("button", { name: "Reset" }).click();
    await expect(rows(page)).toHaveCount(45);
    await page.getByRole("slider", { name: /min\. confidence/i }).fill("0.95");
    await expect(page.locator(".det-field--range output")).toHaveText("95%");
    const count = await rows(page).count();
    expect(count).toBeLessThan(45);
  });

  test("opens the SAR view with mask toggle, scale bar and badge", async ({ page }) => {
    await rows(page).first().click();
    await expect(page).toHaveURL(/detection=DET-/);
    const sar = page.locator(".sar-view");
    await expect(sar.locator(".sar-frame")).toHaveAttribute("aria-busy", "false");
    await expect(sar.locator(".demo-badge")).toBeVisible();
    await expect(sar.locator(".sar-scale")).toContainText(/m|km/);
    const mask = sar.locator(".sar-mask");
    await expect(mask).toBeVisible();
    await page.getByRole("switch", { name: /segmentation mask/i }).uncheck();
    await expect(mask).toBeHidden();
    await expect(page.locator(".facts")).toContainText("Confidence");
    await page.getByRole("button", { name: "All detections" }).click();
    await expect(rows(page)).toHaveCount(45);
  });

  test("has no WCAG A/AA violations", async ({ page }) => {
    const { violations } = await new AxeBuilder({ page }).exclude(".leaflet-container").withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
  });
});
