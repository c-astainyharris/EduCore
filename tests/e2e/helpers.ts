import { expect, type Page } from "@playwright/test";
import { totp } from "../../apps/api/src/security/mfa.ts";
import { DEV_PASSWORD, DEV_TOTP_SECRET } from "../../prisma/seed/constants.ts";
import { en } from "../../packages/shared/src/words/en.ts";

export const words = en;

/** Sign in through the real screens. MFA accounts get the development security code. */
export async function signIn(page: Page, identifier: string, opts: { path?: string; mfa?: boolean } = {}) {
  await page.goto(opts.path ?? "/sign-in");
  await page
    .getByLabel(en["auth.phoneOrEmail"])
    .or(page.getByLabel(en["auth.studentNumber"]))
    .first()
    .fill(identifier);
  await page.getByLabel(en["auth.password"], { exact: false }).first().fill(DEV_PASSWORD);
  await page.getByRole("button", { name: en["auth.signIn"], exact: true }).click();
  if (opts.mfa) {
    await expect(page.getByRole("heading", { name: en["auth.securityCode"] })).toBeVisible();
    await page.getByLabel(en["auth.securityCode"]).fill(totp(DEV_TOTP_SECRET));
    await page.getByRole("button", { name: en["action.next"] }).click();
  }
}
