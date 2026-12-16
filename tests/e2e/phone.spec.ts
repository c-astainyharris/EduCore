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
