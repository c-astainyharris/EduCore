import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// Reads only. Uses today's date and month in the development data.
test("the principal sees attendance by day, by month and for one student, and downloads Excel (13.3)", async ({
  page,
}) => {
  await signIn(page, "0770000011", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();
  await page.locator("aside").getByRole("link", { name: words["nav.attendanceReports"] }).click();
  await expect(page.getByRole("heading", { name: words["nav.attendanceReports"], level: 1 })).toBeVisible();
  // One day: either today's figures or a plain note that it is not a school day.
  await expect(
    page.getByText(words["attRep.presentRate"]).or(page.getByText(words["attRep.notSchoolDay"])).first(),
  ).toBeVisible();

  await page.getByRole("tab", { name: words["attRep.monthly"] }).click();
  await page.getByRole("combobox", { name: words["results.class"] }).selectOption({ label: "Grade 7A" });
  const table = page.getByRole("table");
  await expect(table.getByRole("rowheader").first()).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: words["attRep.excel"], exact: true }).click();
  expect((await download).suggestedFilename()).toMatch(/^Attendance Grade 7A \d{4}-\d{2}\.xlsx$/);
  await page.getByRole("button", { name: words["attRep.print"], exact: true }).click();
  await expect(
    page.frameLocator(`iframe[title='${words["attRep.print"]}']`).getByText(/Grade 7A attendance/),
  ).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: words["action.close"] }).last().click();

  await page.getByRole("tab", { name: words["attRep.student"] }).click();
  await page.getByRole("combobox", { name: words["results.class"] }).selectOption({ label: "Grade 7A" });
  await expect(page.getByText(/SHA-2026-\d{4} · \d{4}-\d{2}-\d{2} →/)).toBeVisible();
});

test("a teacher's reports list only their own classes", async ({ page }) => {
  await signIn(page, "0770000020");
  await expect(page.getByRole("heading", { name: /Good day, Samuel/ })).toBeVisible();
  await page.goto("/attendance/reports");
  await page.getByRole("tab", { name: words["attRep.monthly"] }).click();
  const select = page.getByRole("combobox", { name: words["results.class"] });
  await expect.poll(() => select.locator("option").allTextContents()).toContain("Grade 7A");
  expect(await select.locator("option").allTextContents()).not.toContain("Grade 10");
});
