import { expect, test } from "@playwright/test";

const SEED_PASSWORD = process.env.SEED_PASSWORD || process.env.E2E_SEED_PASSWORD || "ReproFirstDev!2026";
const DEV_EMAIL = process.env.E2E_DEV_EMAIL || "developer@reprofirst.local";

async function login(page, email, password) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Log in" }).click();
  await expect(page).toHaveURL(/\/bugs$/);
}

test.describe("ReproFirst End-to-End Flows", () => {
  const uniqueEmail = `e2e-${Date.now()}@reprofirst.test`;
  const uniquePassword = "E2ePassword!2026";

  test("1. Register reporter -> immediately lands on /bugs without refresh", async ({ page }) => {
    await page.goto("/register");
    await page.getByLabel("Email").fill(uniqueEmail);
    await page.getByLabel("Password").fill(uniquePassword);
    await page.getByRole("button", { name: "Create account" }).click();

    await expect(page).toHaveURL(/\/bugs$/);
    await expect(page.getByRole("heading", { name: "Bugs" })).toBeVisible();
    await expect(page.getByText(uniqueEmail)).toBeVisible();
  });

  test("2. Create bug with AI step generation & reproduce Demo Bug #1 -> Reproduced + screenshot viewable", async ({
    page,
  }) => {
    await login(page, uniqueEmail, uniquePassword);

    await page.getByRole("link", { name: "Report a bug" }).first().click();
    await expect(page).toHaveURL(/\/bugs\/new$/);

    await page.getByLabel("Title").fill("Login accepts invalid credentials");
    await page
      .getByLabel("Description")
      .fill("Submitting unknown email nobody@example.test and wrong-password signs in instead of rejecting.");
    await page.getByLabel("Target path").fill("/");
    await page.getByLabel("Expected result").fill("Reject invalid credentials with an error message");

    await page.getByRole("button", { name: "Generate Playwright Steps" }).click();
    await expect(page.getByTestId("ai-generated-steps")).toBeVisible();
    await page.getByRole("button", { name: "Apply steps" }).click();

    await page.getByRole("button", { name: /Create bug|Submit bug|Save bug/i }).click();
    await expect(page).toHaveURL(/\/bugs\/[a-f0-9]+$/i);

    await page.getByRole("button", { name: "Run reproduction" }).click();
    await expect(page.getByRole("status")).toContainText(/Reproduced/i, { timeout: 30_000 });
    await expect(page.locator('img[alt*="screenshot" i]')).toBeVisible({ timeout: 15_000 });
  });

  test("3. Reproduce Demo Bug #2 (add to cart adds 2 units) & Demo Bug #3 (subtotal ignores quantity)", async ({
    page,
  }) => {
    await login(page, uniqueEmail, uniquePassword);

    // Demo Bug #2
    await page.getByRole("link", { name: "Report a bug" }).first().click();
    await page.getByLabel("Title").fill("Add to cart adds two units");
    await page.getByLabel("Description").fill('Clicking [data-testid="add-mug"] once sets cart count to 2.');
    await page.getByLabel("Target path").fill("/");
    await page.getByLabel("Expected result").fill("Cart count is 1");
    await page.getByRole("button", { name: "Quick-add example" }).click();
    await page.getByRole("button", { name: /Create bug|Submit bug|Save bug/i }).click();
    await expect(page).toHaveURL(/\/bugs\/[a-f0-9]+$/i);
    await page.getByRole("button", { name: "Run reproduction" }).click();
    await expect(page.getByRole("status")).toContainText(/Reproduced/i, { timeout: 30_000 });

    // Demo Bug #3
    await page.getByRole("link", { name: "← All bugs" }).click();
    await page.getByRole("link", { name: "Report a bug" }).first().click();
    await page.getByLabel("Title").fill("Subtotal ignores item quantity");
    await page
      .getByLabel("Description")
      .fill('Two $12 mugs show [data-testid="cart-subtotal"] as $12.00 instead of $24.00.');
    await page.getByLabel("Target path").fill("/");
    await page.getByLabel("Expected result").fill("Subtotal equals $24.00");
    await page.getByRole("button", { name: "Generate Playwright Steps" }).click();
    await expect(page.getByTestId("ai-generated-steps")).toBeVisible();
    await page.getByRole("button", { name: "Apply steps" }).click();
    await page.getByRole("button", { name: /Create bug|Submit bug|Save bug/i }).click();
    await expect(page).toHaveURL(/\/bugs\/[a-f0-9]+$/i);
    await page.getByRole("button", { name: "Run reproduction" }).click();
    await expect(page.getByRole("status")).toContainText(/Reproduced/i, { timeout: 30_000 });
  });

  test("4. Verify Needs info when an earlier step fails", async ({ page }) => {
    await login(page, uniqueEmail, uniquePassword);

    await page.getByRole("link", { name: "Report a bug" }).first().click();
    await page.getByLabel("Title").fill("Missing button fails early");
    await page.getByLabel("Description").fill("Earlier click step targets a selector that does not exist.");
    await page.getByLabel("Target path").fill("/");
    await page.getByLabel("Expected result").fill("Element displays confirmation");

    await page.getByRole("button", { name: "Quick-add example" }).click();
    const step2Row = page.getByTestId("step-row-1");
    await step2Row.getByLabel("Selector").fill('[data-testid="does-not-exist"]');

    await page.getByRole("button", { name: /Create bug|Submit bug|Save bug/i }).click();
    await expect(page).toHaveURL(/\/bugs\/[a-f0-9]+$/i);
    await page.getByRole("button", { name: "Run reproduction" }).click();
    await expect(page.getByRole("status")).toContainText(/Needs info/i, { timeout: 30_000 });
  });

  test("5. Verify developer sees cross-reporter bugs & AI Metrics page", async ({ page }) => {
    await login(page, DEV_EMAIL, SEED_PASSWORD);

    await expect(page.getByText("Login accepts invalid credentials").first()).toBeVisible();
    await page.getByRole("link", { name: "AI Metrics" }).click();
    await expect(page).toHaveURL(/\/ai-metrics$/);
    await expect(page.getByRole("heading", { name: /AI Metrics|AI Observability/i })).toBeVisible();
  });

  test("6. Search/filter bug list, edit bug, delete bug via ConfirmModal", async ({ page }) => {
    await login(page, uniqueEmail, uniquePassword);

    await page.getByLabel("Search bugs").fill("Missing button");
    await expect(page.getByRole("link", { name: "Missing button fails early" })).toBeVisible();

    await page.getByRole("link", { name: "Missing button fails early" }).click();
    await page.getByRole("button", { name: "Edit bug" }).click();
    await page.getByLabel("Title").fill("Missing button fails early (edited)");
    await page.getByRole("button", { name: "Save changes" }).click();
    await expect(
      page.getByRole("heading", { name: "Missing button fails early (edited)" }),
    ).toBeVisible();

    await page.getByRole("button", { name: "Delete" }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByRole("button", { name: "Delete bug" }).click();
    await expect(page).toHaveURL(/\/bugs$/);
  });
});
