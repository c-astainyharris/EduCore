import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// Takes today's roll for Grade 7 on the seeded data (changes the development database).
test("a roll taken without internet is kept on the phone and sent when back online (16.3)", async ({
  page,
  context,
}) => {
  await signIn(page, "0770000020");
  await expect(page.getByRole("heading", { name: /Good day, Samuel/ })).toBeVisible();
  await page.locator("aside").getByRole("link", { name: words["nav.attendance"], exact: true }).click();
  await expect(page.getByRole("radiogroup").first()).toBeVisible();

  await context.setOffline(true);
  await expect(page.getByText(words["attendance.offlineTitle"])).toBeVisible();
  await page.getByRole("button", { name: words["attendance.markRestPresent"] }).click();
  await page.getByRole("button", { name: words["attendance.saveOnPhone"] }).click();
  await expect(page.getByText(words["attendance.savedOnPhone"]).first()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: "Rolls not sent yet: 1" }).first()).toBeVisible();

  await context.setOffline(false);
  await expect(page.getByText(words["attendance.allSent"])).toBeVisible({ timeout: 15_000 });
});
