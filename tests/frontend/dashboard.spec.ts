import { expect, test, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { authenticate, fixtureIncidents, mockWorkspace } from "./fixtures";

// A queue with every filter represented: two open high-risk, one escalated, one in cleanup, one closed.
const base = fixtureIncidents[0];
const queue = [
  structuredClone(base),
  { ...structuredClone(base), id: "t-high-2", displayId: "#103", title: "Oil Rocks sheen", risk: "HIGH", status: "under_review", humanDecision: "escalated", reviewStatus: "ESCALATED" },
  { ...structuredClone(base), id: "t-medium", displayId: "#104", title: "Baku Bay film", risk: "MEDIUM", status: "detected" },
  { ...structuredClone(base), id: "t-cleaning", displayId: "#105", title: "Shah Deniz discharge", risk: "MEDIUM", status: "cleaning", humanDecision: "response_approved", reviewStatus: "CLEANING" },
  structuredClone(fixtureIncidents[1]),
];

const rows = (page: Page) => page.locator(".incident-row");
const kpi = (page: Page, name: RegExp) => page.getByRole("group", { name: /summary/i }).getByRole("button", { name });
const chip = (page: Page, name: RegExp) => page.getByRole("radiogroup", { name: "Filter" }).getByRole("radio", { name });

async function expectNoViolations(page: Page) {
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
}

test.describe("dashboard queue", () => {
  test.beforeEach(async ({ page, context }) => {
    await authenticate(context);
    await mockWorkspace(page, { incidents: queue });
    await page.goto("/dashboard");
    await expect(rows(page)).toHaveCount(5);
  });

  test("KPI tiles show the counts and filter the queue", async ({ page }) => {
    await expect(kpi(page, /^open/i)).toContainText("4");
    await expect(kpi(page, /^high risk/i)).toContainText("2");
    await expect(kpi(page, /^awaiting decision/i)).toContainText("3");
    await expect(kpi(page, /^cleaning/i)).toContainText("1");

    await kpi(page, /^high risk/i).click();
    await expect(kpi(page, /^high risk/i)).toHaveAttribute("aria-pressed", "true");
    await expect(rows(page)).toHaveCount(2);
    await expect(chip(page, /high risk/i)).toHaveAttribute("aria-checked", "true");

    // "Open" lists only active incidents, matching its count — the resolved one is hidden.
    await kpi(page, /^open/i).click();
    await expect(rows(page)).toHaveCount(4);
    await expect(page.getByText("Resolved terminal observation")).toHaveCount(0);

    // Pressing the active tile again clears the filter.
    await kpi(page, /^open/i).click();
    await expect(kpi(page, /^open/i)).toHaveAttribute("aria-pressed", "false");
    await expect(chip(page, /^all/i)).toHaveAttribute("aria-checked", "true");
    await expect(rows(page)).toHaveCount(5);
  });

  test("filter chips select by click and by arrow keys", async ({ page }) => {
    await chip(page, /needs review/i).click();
    await expect(rows(page)).toHaveCount(3);
    await expect(kpi(page, /^awaiting decision/i)).toHaveAttribute("aria-pressed", "true");

    // One tab stop: only the checked chip is focusable; arrows move and select.
    await expect(chip(page, /needs review/i)).toHaveAttribute("tabindex", "0");
    await expect(chip(page, /^all/i)).toHaveAttribute("tabindex", "-1");
    await chip(page, /needs review/i).press("ArrowRight");
    await expect(chip(page, /cleaning/i)).toBeFocused();
    await expect(chip(page, /cleaning/i)).toHaveAttribute("aria-checked", "true");
    await expect(rows(page)).toHaveCount(1);
    await page.keyboard.press("Home");
    await expect(chip(page, /^all/i)).toBeFocused();
    await expect(rows(page)).toHaveCount(5);
    await page.keyboard.press("ArrowLeft");
    await expect(chip(page, /cleaning/i)).toHaveAttribute("aria-checked", "true");
  });

  test("an empty filter explains itself and offers a way back", async ({ page }) => {
    await page.unroute("**/api/**");
    await mockWorkspace(page, { incidents: queue.filter((i) => i.status !== "cleaning") });
    await page.reload();
    await chip(page, /cleaning/i).click();
    await expect(page.getByText("Nothing matches this filter")).toBeVisible();
    await page.getByRole("button", { name: "Clear filter" }).click();
    await expect(rows(page)).toHaveCount(4);
  });

  test("queue with an active filter has no WCAG A/AA violations", async ({ page }) => {
    await kpi(page, /^high risk/i).click();
    await expectNoViolations(page);
  });
});

test.describe("incident decisions", () => {
  test("operator moves an incident through review with the decision buttons", async ({ page, context }) => {
    await authenticate(context);
    await mockWorkspace(page);
    const decisions: string[] = [];
    page.on("request", (r) => { if (r.url().endsWith("/decision")) decisions.push(r.postDataJSON()?.action); });
    await page.goto("/dashboard");
    await page.getByRole("button", { name: /sangachal coastal observation/i }).click();

    const actions = page.getByRole("group", { name: "Next decision" });
    await expect(actions.getByRole("button")).toHaveText(["Confirm spill", "Reject", "Escalate", "Create report"]);
    const stepper = page.getByRole("list", { name: "Decision progress" });
    await expect(stepper.locator('[aria-current="step"]')).toContainText("Review");
    await expectNoViolations(page);

    await actions.getByRole("button", { name: "Confirm spill" }).click();
    await expect(page.getByRole("status").filter({ hasText: "Saved: Confirm spill" })).toBeVisible();
    await expect(stepper.locator('[aria-current="step"]')).toContainText("Confirmed");
    await expect(stepper.getByText("(done)")).toHaveCount(1);
    await expect(actions.getByRole("button", { name: "Start cleanup" })).toBeVisible();

    await actions.getByRole("button", { name: "Start cleanup" }).click();
    await expect(stepper.locator('[aria-current="step"]')).toContainText("Cleanup");
    await actions.getByRole("button", { name: "Mark resolved" }).click();
    await expect(stepper.locator('[aria-current="step"]')).toContainText("Resolved");
    await expect(page.getByText("No further status changes.")).toBeVisible();
    expect(decisions).toEqual(["confirm", "mark_cleaning", "resolve"]);
  });

  test("reject is offered as a destructive choice and ends the stepper", async ({ page, context }) => {
    await authenticate(context);
    await mockWorkspace(page);
    await page.goto("/dashboard");
    await page.getByRole("button", { name: /sangachal coastal observation/i }).click();
    const reject = page.getByRole("group", { name: "Next decision" }).getByRole("button", { name: "Reject" });
    await expect(reject).toHaveClass(/ui-button--danger/);
    await reject.click();
    await expect(page.getByRole("list", { name: "Decision progress" })).toHaveCount(0);
    await expect(page.getByText("Rejected as a false positive")).toBeVisible();
  });

  test("viewers see why there are no decision buttons", async ({ page, context }) => {
    await authenticate(context);
    await mockWorkspace(page, { role: "viewer" });
    await page.goto("/dashboard");
    await expect(page.getByRole("toolbar", { name: "Main actions" })).toContainText(/view-only access/i);
    await page.getByRole("button", { name: /sangachal coastal observation/i }).click();
    await expect(page.getByRole("group", { name: "Next decision" })).toHaveCount(0);
    await expect(page.getByText(/an operator or admin account is required/i)).toBeVisible();
    await expectNoViolations(page);
  });

  test("a link to a missing incident says so and can be closed", async ({ page, context }) => {
    await authenticate(context);
    await mockWorkspace(page);
    await page.goto("/dashboard?incident=missing");
    const notice = page.getByRole("status").filter({ hasText: /not found/i });
    await expect(notice).toBeVisible();
    await notice.getByRole("button", { name: "Close" }).click();
    await expect(notice).toHaveCount(0);
  });
});
