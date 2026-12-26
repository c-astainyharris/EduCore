// The application shell: collapsible sidebar, section label, year chip and top-bar search.
import { expect, test, type Page } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

/** signIn returns before the last response lands; wait for the shell before moving on. */
const shellReady = (page: Page) => expect(page.locator("aside").first()).toBeVisible();

test("the sidebar collapses to icons and remembers the choice", async ({ page }) => {
  await signIn(page, "0770000020"); // teacher, no security code needed
  await shellReady(page);
  const aside = page.locator("aside").first();
  await expect(aside).toBeVisible();
  const wide = (await aside.boundingBox())!.width;
  expect(wide).toBeGreaterThan(200);

  await page.getByRole("button", { name: words["app.collapseMenu"] }).click();
  await expect
    .poll(async () => (await aside.boundingBox())!.width)
    .toBeLessThan(120);
  expect(await page.evaluate(() => localStorage.getItem("educore.navCollapsed"))).toBe("1");
  // Icons still work: a link keeps its accessible name.
  await page.getByRole("link", { name: words["nav.attendance"], exact: true }).click();
  await expect(page).toHaveURL(/\/attendance/);

  await page.reload();
  await expect
    .poll(async () => (await aside.boundingBox())!.width)
    .toBeLessThan(120);

  await page.getByRole("button", { name: words["app.expandMenu"] }).click();
  await expect
    .poll(async () => (await aside.boundingBox())!.width)
    .toBeGreaterThan(200);
});

test("the top bar names the section and the current school year", async ({ page }) => {
  await signIn(page, "0770000011", { mfa: true }); // principal
  await shellReady(page);
  await page.goto("/students");
  // "School · Students" under the school name, plus the year chip.
  await expect(page.getByText(`${words["nav.groupSchool"]} · ${words["nav.students"]}`)).toBeVisible();
  await expect(page.getByText("2026/2027")).toBeVisible();
});

test("top-bar search finds a student and a staff member", async ({ page }) => {
  await signIn(page, "0770000011", { mfa: true }); // principal: whole-school student.read + user.manage
  await shellReady(page);
  const box = page.getByLabel(words["app.search"]);
  await box.fill("Isaac");
  const studentHit = page.getByRole("button", { name: /Isaac Nyumah/ });
  await expect(studentHit).toBeVisible();
  await studentHit.click();
  await expect(page).toHaveURL(/\/students\/[0-9a-f-]{36}/);

  await box.fill("Samuel");
  await expect(page.getByText(words["app.searchStaffGroup"])).toBeVisible();
  await page.getByRole("button", { name: /Samuel K\. Johnson/ }).click();
  await expect(page).toHaveURL(/\/staff\?q=Samuel/);
  // The staff list is filtered to the match.
  await expect(page.getByText("Samuel K. Johnson").first()).toBeVisible();
});
