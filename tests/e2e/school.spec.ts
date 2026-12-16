import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

test.describe("school staff", () => {
  test("a teacher signs in, sees teaching items only, and opens a roll", async ({ page }) => {
    await signIn(page, "0770000020");
    await expect(page.getByRole("heading", { name: /Good day, Samuel/ })).toBeVisible();
    const nav = page.locator("aside");
    await expect(nav.getByRole("link", { name: words["nav.attendance"], exact: true })).toBeVisible();
    await expect(nav.getByRole("link", { name: words["nav.fees"] })).toHaveCount(0);
    await expect(nav.getByRole("link", { name: words["nav.staffRoles"] })).toHaveCount(0);
    await nav.getByRole("link", { name: words["nav.attendance"], exact: true }).click();
    await expect(page.getByRole("button", { name: words["attendance.markRestPresent"] })).toBeVisible();
    await expect(page.getByRole("radiogroup").first()).toBeVisible();
  });

  test("the principal needs a security code and sees gradesheets waiting", async ({ page }) => {
    await signIn(page, "0770000011", { mfa: true });
    await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();
    await page.locator("aside").getByRole("link", { name: words["nav.gradesheets"] }).click();
    await page.getByRole("button", { name: words["status.submitted"] }).click();
    await expect(page.getByText("English").first()).toBeVisible();
  });

  test("report cards: the principal sees which grades each student still waits for (D59)", async ({
    page,
  }) => {
    await signIn(page, "0770000011", { mfa: true });
    await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();
    await page.locator("aside").getByRole("link", { name: words["nav.reportCards"] }).click();
    await expect(page.getByText(words["cards.howMade"])).toBeVisible();
    await page.getByRole("combobox", { name: words["results.class"] }).selectOption({ label: "Grade 7A" });
    await page.getByRole("combobox", { name: words["results.for"] }).selectOption({ label: "Period 1" });
    await expect(page.getByText(words["cards.waiting"]).first()).toBeVisible();
    await expect(page.getByText(/Not released yet: .*English/).first()).toBeVisible();
  });

  test("a teacher has no report cards menu and cannot open the page", async ({ page }) => {
    await signIn(page, "0770000020");
    await expect(page.getByRole("heading", { name: /Good day, Samuel/ })).toBeVisible();
    await expect(page.locator("aside").getByRole("link", { name: words["nav.reportCards"] })).toHaveCount(0);
    await page.goto("/report-cards");
    await expect(page.getByText(words["error.FORBIDDEN"])).toBeVisible();
  });
});

test.describe("parents and students", () => {
  test("a parent sees only their own children", async ({ page }) => {
    await signIn(page, "0770000050", { path: "/parent/sign-in" });
    await expect(page.getByRole("heading", { name: words["portal.myChildren"] })).toBeVisible();
    await expect(page.getByText("Aaron Toe")).toBeVisible();
    await expect(page.getByText("Peter Doe")).toHaveCount(0);
  });

  test("a student signs in with the student number", async ({ page }) => {
    await signIn(page, "SHA-2026-0013", { path: "/student/sign-in" });
    await expect(page.getByRole("heading", { name: words["portal.myPage"] })).toBeVisible();
    await expect(page.getByText("Peter Doe")).toBeVisible();
    await page.getByText("Peter Doe").click();
    await page.getByRole("tab", { name: words["nav.reportCards"] }).click();
    await expect(page.getByText(words["cards.none"])).toBeVisible();
  });

  test("wrong password shows one plain message", async ({ page }) => {
    await page.goto("/sign-in");
    await page.getByLabel(words["auth.phoneOrEmail"]).fill("0770000099");
    await page.getByLabel(words["auth.password"]).first().fill("not-the-password");
    await page.getByRole("button", { name: words["auth.signIn"], exact: true }).click();
    await expect(page.getByRole("alert").or(page.locator(".bg-danger-soft")).first()).toBeVisible();
  });
});

test.describe("EduCore team", () => {
  test("the team signs in to its own pages, separate from school menus", async ({ page }) => {
    await signIn(page, "0770000001", { mfa: true });
    await expect(page.getByRole("heading", { name: words["nav.platformSchools"] })).toBeVisible();
    await expect(page.getByText(words["nav.platformTeam"], { exact: true })).toBeVisible();
    await expect(page.locator("aside")).toHaveCount(0);
    await page.getByRole("cell", { name: "Riverside Model School" }).click();
    await expect(page.getByRole("dialog").getByText(words["platform.featuresHelp"])).toBeVisible();
  });
});
