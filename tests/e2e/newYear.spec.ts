import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// Reads only: nothing is saved, so the development data keeps one school year.
test("next school year is filled in from this one, and the year start waits for it (SCH-02, STU-14)", async ({
  page,
}) => {
  await signIn(page, "0770000011", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();

  await page.locator("aside").getByRole("link", { name: words["nav.yearStart"] }).click();
  await expect(page.getByText(words["yearStart.noPlannedYear"])).toBeVisible();

  await page.goto("/setup/years");
  await page.getByRole("button", { name: words["newYear.add"] }).click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByLabel(words["newYear.name"])).toHaveValue("2027/2028");
  // Terms move 52 weeks so they still start on a Monday; Christmas stays on 25 December.
  await expect(dialog.getByLabel(words["newYear.starts"]).first()).toHaveValue("2027-09-06");
  await expect(dialog.locator("input[type=date][value='2027-12-25']")).toHaveCount(1);
  await dialog.getByRole("button", { name: words["action.cancel"] }).click();

  // The class page lets the school choose where Grade 7 moves up to.
  await page.goto("/setup/levels");
  await page
    .getByRole("link", { name: /^Grade 7/ })
    .first()
    .click();
  await page.getByRole("button", { name: words["action.change"] }).first().click();
  await expect(page.getByRole("dialog").getByLabel(words["setup.nextClass"])).toBeVisible();
});
