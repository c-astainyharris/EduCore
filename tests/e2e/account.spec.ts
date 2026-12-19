import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";
import { DEV_PASSWORD } from "../../prisma/seed/constants.ts";

// A teacher changes the password from the user menu, then changes it back (AUTH-02, AUTH-09).
test("a teacher changes their own password and other devices are signed out (AUTH-02)", async ({
  page,
  browser,
}) => {
  // A second device, signed in first, must be signed out by the change.
  const other = await browser.newContext();
  const otherPage = await other.newPage();
  await signIn(otherPage, "0770000021");
  await expect(otherPage.getByRole("heading", { name: /Good day/ })).toBeVisible();

  await signIn(page, "0770000021");
  await expect(page.getByRole("heading", { name: /Good day/ })).toBeVisible();
  await page.getByRole("button", { name: words["nav.myProfile"] }).click();
  await page.getByRole("menuitem", { name: words["account.changePassword"] }).click();
  await expect(page.getByRole("heading", { name: words["account.title"] })).toBeVisible();

  const change = async (from: string, to: string) => {
    await page.getByRole("textbox", { name: words["account.current"], exact: true }).fill(from);
    await page.getByRole("textbox", { name: words["account.next"], exact: true }).fill(to);
    await page.getByRole("textbox", { name: words["account.repeat"], exact: true }).fill(to);
    await page.getByRole("button", { name: words["account.changePassword"] }).click();
  };

  // An easy password is refused with a plain message.
  await change(DEV_PASSWORD, "Password123!");
  await expect(page.getByText(words["error.PASSWORD_WEAK"])).toBeVisible();

  await change(DEV_PASSWORD, "Cassava-leaf-2027");
  await expect(page.getByText(words["account.changed"])).toBeVisible();

  // The other device is signed out at its next request.
  await otherPage.reload();
  await expect(otherPage.getByLabel(words["auth.password"]).first()).toBeVisible();
  await other.close();

  // This device is still signed in; put the password back for the other tests.
  await change("Cassava-leaf-2027", DEV_PASSWORD);
  await expect(page.getByText(words["account.changed"]).first()).toBeVisible();
});
