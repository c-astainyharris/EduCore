import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// A parent asks for a password code (that queues a real SMS; no worker runs in the browser tests,
// so it stays waiting to send). The principal opens it and sees its history (COM-02, D66).
test("each SMS shows its history on the Messages page (COM-02)", async ({ page }) => {
  const asked = await page.request.post("/api/v1/auth/reset/sms-request", { data: { phone: "0770000050" } });
  expect(asked.ok()).toBe(true);

  await signIn(page, "0770000011", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();
  await page.locator("aside").getByRole("link", { name: words["nav.messages"] }).click();
  await page.getByRole("cell", { name: words["sms.kind_account_code"] }).first().click();

  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: words["messages.history"] })).toBeVisible();
  await expect(dialog.getByText(words["status.queued"]).first()).toBeVisible();
  // The phone number is hidden except its last three digits.
  await expect(dialog.getByText(/^\+•+050$/)).toBeVisible();
});
