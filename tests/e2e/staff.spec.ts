import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// Adds a staff member to the seeded school (changes the development database).
test("the owner adds a teacher, the teacher sets a password with the code and signs in (STF-01, STF-02)", async ({
  page,
}) => {
  const phone = `0770${String(Date.now()).slice(-6)}`;
  const name = `Hawa J. Kamara ${phone.slice(-4)}`;
  await signIn(page, "0770000010", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Martha/ })).toBeVisible();
  await page.goto("/staff");
  await page.getByRole("button", { name: words["staff.add"] }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(words["staff.fullName"]).fill(name);
  await dialog.getByLabel(words["staff.phone"]).fill(phone);
  await dialog.getByRole("button", { name: words["staff.addButton"] }).click();

  await expect(page.getByRole("dialog").getByText(words["staff.codeTitle"])).toBeVisible();
  const shown = await page.getByRole("dialog").locator(".font-mono").innerText();
  const code = shown.replace(/\s/g, "");
  expect(code).toMatch(/^\d{8}$/);
  await page.getByRole("button", { name: words["staff.codeDone"] }).click();
  await expect(page.getByRole("cell", { name })).toBeVisible();

  // The new teacher, on another browser session.
  await page.context().clearCookies();
  await page.goto("/account-setup");
  await page.getByLabel(words["auth.phoneOrEmail"]).fill(phone);
  await page.getByLabel(words["auth.setupCode"]).fill(shown);
  await page.getByLabel(words["auth.newPassword"]).fill("Harmattan-2027");
  await page.getByLabel(words["auth.confirmPassword"]).fill("Harmattan-2027");
  await page.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByText(words["auth.setupDone"])).toBeVisible();

  await page.getByRole("link", { name: words["auth.signIn"] }).first().click();
  await page.getByLabel(words["auth.phoneOrEmail"]).fill(phone);
  await page.getByLabel(words["auth.password"]).first().fill("Harmattan-2027");
  await page.getByRole("button", { name: words["auth.signIn"], exact: true }).click();
  await expect(page.getByRole("heading", { name: /Good day, Hawa/ })).toBeVisible();
});
