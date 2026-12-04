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

  test("reduced motion shows the headings in their final ink colour", async ({ page }) => {
    await page.goto("/");
    const h2 = page.getByRole("heading", { name: heading });
    await expect(h2).toHaveText("The sea, the signals, the whole picture.");
    const [word, ink] = await h2.evaluate((el) => [getComputedStyle(el.querySelector("span span")!).color, getComputedStyle(el).color]);
    expect(word).toBe(ink);
  });

  test.describe("with motion", () => {
    test.use({ reducedMotion: "no-preference" });

    test("words turn from gray to ink once the heading scrolls into view", async ({ page }) => {
      await page.goto("/");
      const h2 = page.getByRole("heading", { name: heading });
      await expect(h2).toHaveAttribute("data-shown", "false");
      await h2.scrollIntoViewIfNeeded();
      await expect(h2).toHaveAttribute("data-shown", "true");
      const last = h2.locator("span span").last();
      await expect.poll(async () => (await last.evaluate((el) => getComputedStyle(el).color)) === (await h2.evaluate((el) => getComputedStyle(el).color))).toBe(true);
    });
  });
});
