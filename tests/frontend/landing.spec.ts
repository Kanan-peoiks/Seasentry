import { expect, test } from "@playwright/test";

test.describe("cinematic landing story", () => {
  test.use({ reducedMotion: "no-preference" });

  // The story only runs with WebGL; headless runners without a GPU get the static hero instead.
  test.beforeEach(async ({ page }) => {
    await page.goto("about:blank");
    const webgl = await page.evaluate(() => Boolean(document.createElement("canvas").getContext("webgl")));
    test.skip(!webgl, "WebGL unavailable in this browser");
  });

  test("renders the chaptered story with a way to skip it", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    const rail = page.getByRole("navigation", { name: /story chapters/i });
    await expect(rail.getByRole("button")).toHaveCount(8);
    await expect(page.getByRole("link", { name: /skip the story/i })).toHaveAttribute("href", "#capabilities");
  });

  test("chapter rail jumps to the detection chapter", async ({ page }) => {
    await page.goto("/");
    await page.getByRole("navigation", { name: /story chapters/i }).getByRole("button", { name: "Detect" }).click();
    await expect(page.getByRole("navigation", { name: /story chapters/i }).getByRole("button", { name: "Detect" })).toHaveAttribute("aria-current", "step");
    await expect(page.getByText(/area and confidence are illustrative/i)).toBeVisible();
  });
});

test("reduced motion keeps the static hero and skips the story", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(page.getByRole("navigation", { name: /story chapters/i })).toHaveCount(0);
});

test.describe("section headline reveal", () => {
  const heading = /the sea, the signals/i;

  test("reduced motion leaves the headings in place, read as one sentence", async ({ page }) => {
    await page.goto("/");
    const h2 = page.getByRole("heading", { name: "The sea, the signals, the whole picture." });
    await expect(h2).toBeVisible();
    await expect(h2).not.toHaveAttribute("data-reveal");
    const word = h2.locator("[aria-hidden] span span span").last();
    await expect(word).toHaveCSS("opacity", "1");
  });

  test.describe("with motion", () => {
    test.use({ reducedMotion: "no-preference" });

    test("words rise into place once the heading scrolls into view", async ({ page }) => {
      await page.goto("/");
      const h2 = page.getByRole("heading", { name: heading });
      await expect(h2).toHaveAttribute("data-reveal", "armed");
      await h2.scrollIntoViewIfNeeded();
      await expect(h2).toHaveAttribute("data-reveal", "shown");
      const last = h2.locator("[aria-hidden] span span span").last();
      await expect(last).toHaveCSS("opacity", "1");
      await expect(last).toHaveCSS("transform", /none|matrix\(1, 0, 0, 1, 0, 0\)/);
    });
  });
});

test("the evidence card compares the radar image with the detection outline", async ({ page }) => {
  await page.goto("/");
  const slider = page.getByRole("slider", { name: /compare original imagery and detection overlay/i });
  await slider.fill("30");
  await expect(slider).toHaveAttribute("aria-valuetext", "Original imagery 30%, Detection overlay 70%");
  await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", "Original imagery 31%, Detection overlay 69%");
});

test("About links point to the info site", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("contentinfo").getByRole("link", { name: /about seasentry/i })).toHaveAttribute("href", "https://info.seasentry.space");
});
