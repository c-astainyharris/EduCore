import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

/** The most recent weekday before today (rolls can be taken up to 7 days back). */
function lastWeekday(): string {
  const d = new Date();
  do d.setUTCDate(d.getUTCDate() - 1);
  while (d.getUTCDay() === 0 || d.getUTCDay() === 6);
  return d.toISOString().slice(0, 10);
}

// Changes the development data: an earlier day's roll for Grade 7A is taken (if missing) and then changed.
test("changing an earlier day's roll asks for a reason (ATT-05)", async ({ page }) => {
  const day = lastWeekday();
  // The development year's Christmas break has no school days to take or change.
  test.skip(day >= "2026-12-21" && day <= "2027-01-01", "No school on that day");
  await signIn(page, "0770000020");
  await expect(page.getByRole("heading", { name: /Good day, Samuel/ })).toBeVisible();
  await page.goto("/attendance");
  await page.getByLabel(words["attendance.date"]).fill(day);
  const first = page.getByRole("radiogroup").first();
  await expect(first).toBeVisible();
  const save = page.getByRole("button", { name: words["action.saveRoll"] });

  // Make sure the day has a roll, then change one student.
  await page.getByRole("button", { name: words["attendance.markRestPresent"] }).click();
  if (await page.getByLabel(words["attendance.changeReason"]).isVisible())
    await page.getByLabel(words["attendance.changeReason"]).fill("Taking the roll for the test");
  await save.click();
  await expect(page.getByText(words["attendance.sent"]).first()).toBeVisible();

  const current = await first.getByRole("radio", { checked: true }).getAttribute("title");
  const other = current === words["status.absent"] ? words["status.present"] : words["status.absent"];
  await first.getByRole("radio", { name: other }).click();
  await expect(page.getByLabel(words["attendance.changeReason"])).toBeVisible();
  await save.click();
  await expect(page.getByText(words["attendance.changeReasonNeeded"])).toBeVisible();
  await page.getByLabel(words["attendance.changeReason"]).fill("Parent brought a note the next morning");
  await save.click();
  await expect(page.getByText(words["attendance.sent"]).first()).toBeVisible();
});
