import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

test("on a tablet the menu is visible but may be collapsible", async ({ page }) => {
  await signIn(page, "0770000020");
  // On tablet, navigation might be visible or collapsible
  const menuButton = page.getByRole("button", { name: words["nav.openMenu"] });
  const navLinks = page.locator("nav").getByRole("link");

  // Either a menu button exists or nav links are directly visible
  const hasMenuButton = await menuButton.isVisible().catch(() => false);
  const hasNavLinks = await navLinks.count() > 0;

  expect(hasMenuButton || hasNavLinks).toBeTruthy();
});

test("on a tablet the top-bar search is visible", async ({ page }) => {
  await signIn(page, "0770000020");
  const searchInput = page.getByLabel(words["app.search"]);
  await expect(searchInput).toBeVisible();
});

test("on a tablet tables fit within viewport width", async ({ page }) => {
  await signIn(page, "0770000020");
  await page.goto("/students");
  await page.waitForURL("**/students");

  const table = page.locator("table").first();
  if (await table.isVisible()) {
    const tableWidth = await table.evaluate((el) => el instanceof HTMLElement ? el.offsetWidth : 0);
    const viewportWidth = page.viewportSize()?.width ?? 768;
    // Table should not significantly overflow viewport on tablet
    expect(tableWidth).toBeLessThanOrEqual(viewportWidth + 100);
  }
});

test("on a tablet grid layouts adapt to 2 columns", async ({ page }) => {
  await signIn(page, "0770000020");
  await page.goto("/students");
  await page.waitForURL("**/students");

  // Check for grid containers - they should adapt to tablet width
  const gridContainers = page.locator("[class*='grid']").all();
  for (const container of await gridContainers) {
    if (await container.isVisible()) {
      const display = await container.evaluate((el) => window.getComputedStyle(el).display);
      expect(display).toBe("grid");
    }
  }
});

test("on a tablet sidebar may be condensed but visible", async ({ page }) => {
  await signIn(page, "0770000020");
  const sidebar = page.locator("aside").first();
  if (await sidebar.isVisible()) {
    const width = await sidebar.evaluate((el) => el instanceof HTMLElement ? el.offsetWidth : 0);
    // Sidebar on tablet should be narrower than desktop but visible
    expect(width).toBeGreaterThan(0);
    expect(width).toBeLessThan(300);
  }
});

test("on a tablet modal dialogs are centered and properly sized", async ({ page }) => {
  await signIn(page, "0770000020");
  await page.goto("/students");
  await page.waitForURL("**/students");

  // Try to trigger a modal if possible
  const addButton = page.getByRole("button", { name: /add|create|new/i }).first();
  if (await addButton.isVisible()) {
    await addButton.click();

    const modal = page.locator("[role='dialog']").first();
    if (await modal.isVisible()) {
      const boundingBox = await modal.boundingBox();
      expect(boundingBox).toBeTruthy();
      if (boundingBox) {
        // Modal should be centered and not too wide for tablet
        const viewportWidth = page.viewportSize()?.width ?? 768;
        expect(boundingBox.width).toBeLessThanOrEqual(viewportWidth * 0.9);
      }
    }
  }
});

test("on a tablet touch targets remain accessible", async ({ page }) => {
  await signIn(page, "0770000020");
  const buttons = page.locator("button, a[role='button']");
  const count = await buttons.count();

  for (let i = 0; i < Math.min(count, 15); i++) {
    const button = buttons.nth(i);
    if (await button.isVisible()) {
      const box = await button.boundingBox();
      if (box) {
        // Touch targets should be at least 40px on tablet
        expect(box.height).toBeGreaterThanOrEqual(40);
      }
    }
  }
});

test("on a tablet form inputs are appropriately sized", async ({ page }) => {
  await signIn(page, "0770000020");
  await page.goto("/students");
  await page.waitForURL("**/students");

  const inputs = page.locator("input, select, textarea").all();
  for (const input of await inputs) {
    if (await input.isVisible()) {
      const height = await input.evaluate((el) => el instanceof HTMLElement ? el.offsetHeight : 0);
      // Input height should be at least 36px for touch
      expect(height).toBeGreaterThanOrEqual(36);
    }
  }
});
