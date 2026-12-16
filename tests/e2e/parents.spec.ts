import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// Invites a seeded parent of Grade 7 (changes the development database).
test("the principal invites a parent, prints a slip, and the parent signs in with it (PRT-01..04)", async ({
  page,
}) => {
  await signIn(page, "0770000011", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();
  await page.locator("aside").getByRole("link", { name: words["nav.portalAccounts"] }).click();
  await page.getByLabel(words["portalAcc.class"]).selectOption({ label: "Grade 7A" });

  const row = page
    .getByRole("row")
    .filter({ has: page.getByRole("button", { name: words["portalAcc.invite"] }) })
    .first();
  await expect(row).toBeVisible();
  const shownPhone = await row.locator("td .font-mono").innerText();
  const phone = shownPhone.replace(/\s/g, "");
  await row.getByRole("button", { name: words["portalAcc.invite"] }).click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: words["portalAcc.slipsTitle"] })).toBeVisible();
  await expect(dialog.getByRole("button", { name: words["portalAcc.printSlips"] })).toBeVisible();
  const code = (await dialog.locator("li .font-mono").first().innerText()).replace(/\s/g, "");
  expect(code).toMatch(/^\d{8}$/);
  await dialog.getByRole("button", { name: words["action.close"] }).first().click();
  const sameRow = page.getByRole("row").filter({ hasText: shownPhone });
  await expect(sameRow.getByText(words["status.invited"])).toBeVisible();

  await page.context().clearCookies();
  await page.goto("/account-setup");
  await page.getByLabel(words["auth.phoneOrEmail"]).fill(phone);
  await page.getByLabel(words["auth.setupCode"]).fill(code);
  await page.getByLabel(words["auth.newPassword"]).fill("Plantain-chips-2027");
  await page.getByLabel(words["auth.confirmPassword"]).fill("Plantain-chips-2027");
  await page.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByText(words["auth.setupDone"])).toBeVisible();

  await page.goto("/parent/sign-in");
  await page.getByLabel(words["auth.phoneOrEmail"]).fill(phone);
  await page.getByLabel(words["auth.password"]).first().fill("Plantain-chips-2027");
  await page.getByRole("button", { name: words["auth.signIn"], exact: true }).click();
  await expect(page.getByRole("heading", { name: words["portal.myChildren"] })).toBeVisible();
  await expect(page.getByText(/Grade 7/).first()).toBeVisible();
});

test("a parent who forgot the password can ask for a code by SMS", async ({ page }) => {
  await page.goto("/parent/sign-in");
  await page.getByRole("link", { name: words["auth.forgotLink"] }).click();
  await page.getByLabel(words["staff.phone"]).fill("0770 000 050");
  await page.getByRole("button", { name: words["auth.forgotSend"] }).click();
  await expect(page.getByText(words["auth.forgotSent"])).toBeVisible();
  await expect(page.getByLabel(words["auth.smsCode"])).toBeVisible();
});
