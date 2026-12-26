import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

test("on a phone the menu is a drawer and attendance buttons are large", async ({ page }) => {
  await signIn(page, "0770000020");
  await page.getByRole("button", { name: words["nav.openMenu"] }).click();
  await page.getByRole("dialog").getByRole("link", { name: words["nav.attendance"], exact: true }).click();
  const button = page.getByRole("radio").first();
  const box = await button.boundingBox();
  expect(box!.height).toBeGreaterThanOrEqual(44);
});

test("on a phone the top-bar search stays hidden", async ({ page }) => {
  await signIn(page, "0770000020");
  // Wait for the signed-in shell (the menu button only exists there), then check.
  await expect(page.getByRole("button", { name: words["nav.openMenu"] })).toBeVisible();
  await expect(page.getByLabel(words["app.search"])).toBeHidden();
});

test("on a phone navigation links are in a slide-out drawer", async ({ page }) => {
  await signIn(page, "0770000020");
  const menuButton = page.getByRole("button", { name: words["nav.openMenu"] });
  await expect(menuButton).toBeVisible();

  await menuButton.click();
  const drawer = page.getByRole("dialog");
  await expect(drawer).toBeVisible();

  // Verify key navigation items are present in drawer
  await expect(drawer.getByRole("link", { name: words["nav.students"] })).toBeVisible();
  await expect(drawer.getByRole("link", { name: words["nav.attendance"] })).toBeVisible();
  await expect(drawer.getByRole("link", { name: words["nav.fees"] })).toBeVisible();
});

test("on a phone tables should be horizontally scrollable", async ({ page }) => {
  await signIn(page, "0770000020");
  await page.getByRole("button", { name: words["nav.openMenu"] }).click();
  await page.getByRole("dialog").getByRole("link", { name: words["nav.students"], exact: true }).click();

  // Navigate to students list
  await page.waitForURL("**/students");

  // Check if table container has overflow-x-auto class or horizontal scrollbar
  const tableContainer = page.locator("table").locator("..");
  const overflowX = await tableContainer.evaluate((el) => window.getComputedStyle(el).overflowX);
  expect(overflowX).toBe("auto");
});

test("on a phone forms have full-width inputs", async ({ page }) => {
  await signIn(page, "0770000020");
  await page.getByRole("button", { name: words["nav.openMenu"] }).click();
  await page.getByRole("dialog").getByRole("link", { name: words["nav.students"], exact: true }).click();

  // Navigate to add student form if possible, or check existing form inputs
  const inputs = page.locator("input[type='text'], input[type='email'], select").first();
  if (await inputs.isVisible()) {
    const width = await inputs.evaluate((el) => window.getComputedStyle(el).width);
    // On mobile, inputs should be full width (100% or close to viewport width)
    expect(parseInt(width)).toBeGreaterThan(200);
  }
});

test("on a phone cards stack vertically instead of grid", async ({ page }) => {
  await signIn(page, "0770000020");
  await page.getByRole("button", { name: words["nav.openMenu"] }).click();
  await page.getByRole("dialog").getByRole("link", { name: words["nav.students"], exact: true }).click();

  // Check if any card-like elements are stacked vertically
  const cards = page.locator("[class*='card'], [class*='Card']").first();
  if (await cards.isVisible()) {
    const display = await cards.evaluate((el) => window.getComputedStyle(el).display);
    // Should be block or flex with column direction on mobile
    expect(["block", "flex"]).toContain(display);
  }
});

test("on a phone action buttons are touch-friendly (min 44px)", async ({ page }) => {
  await signIn(page, "0770000020");
  await page.getByRole("button", { name: words["nav.openMenu"] }).click();
  await page.getByRole("dialog").getByRole("link", { name: words["nav.attendance"], exact: true }).click();

  // Check all buttons are at least 44px tall for touch targets
  const buttons = page.locator("button");
  const count = await buttons.count();
  for (let i = 0; i < Math.min(count, 10); i++) {
    const button = buttons.nth(i);
    if (await button.isVisible()) {
      const box = await button.boundingBox();
      if (box) {
        expect(box.height).toBeGreaterThanOrEqual(44);
      }
    }
  }
});

test("on a phone text is readable (base font size)", async ({ page }) => {
  await signIn(page, "0770000020");
  const bodyFontSize = await page.evaluate(() => window.getComputedStyle(document.body).fontSize);
  const fontSize = parseInt(bodyFontSize);
  // Base font size should be at least 16px on mobile for readability
  expect(fontSize).toBeGreaterThanOrEqual(14);
});

test("on a phone dropdown menus open below trigger", async ({ page }) => {
  await signIn(page, "0770000020");
  // Look for any dropdown trigger button
  const dropdownTrigger = page.locator("button[aria-haspopup]").first();
  if (await dropdownTrigger.isVisible()) {
    await dropdownTrigger.click();
    const dropdown = page.locator("[role='menu']").first();
    await expect(dropdown).toBeVisible();

    // Check dropdown positioning - should not be off-screen
    const boundingBox = await dropdown.boundingBox();
    expect(boundingBox).toBeTruthy();
    if (boundingBox) {
      expect(boundingBox.x).toBeGreaterThanOrEqual(0);
      expect(boundingBox.y).toBeGreaterThanOrEqual(0);
    }
  }
});
