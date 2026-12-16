import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// Reads only: nothing is released, so the gradesheet tests keep their waiting gradesheet.
test("the principal sees class results, prints the grade list and downloads Excel (RES-05, RES-07)", async ({
  page,
}) => {
  await signIn(page, "0770000011", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();
  await page.locator("aside").getByRole("link", { name: words["nav.results"] }).click();
  await expect(page.getByRole("heading", { name: words["nav.results"], level: 1 })).toBeVisible();

  await page.getByRole("combobox", { name: words["results.class"] }).selectOption({ label: "Grade 7A" });
  await page.getByRole("combobox", { name: words["results.for"] }).selectOption({ label: "Period 1" });

  // Mathematics is released for Period 1; English is still waiting for the principal.
  const table = page.getByRole("table");
  await expect(table.getByRole("columnheader", { name: "MATH" })).toBeVisible();
  await expect(page.getByText(/English: 1 waiting to release/)).toBeVisible();
  await expect(page.getByRole("button", { name: words["results.releaseAll"] })).toBeVisible();
  const firstRow = table.getByRole("row").nth(1);
  await expect(firstRow.getByRole("cell").filter({ hasText: /^\d+$/ }).first()).toBeVisible();

  // The semester is not complete yet.
  await page.getByRole("combobox", { name: words["results.for"] }).selectOption({ label: "1st Semester" });
  await expect(table.getByRole("row").nth(1).getByRole("cell").filter({ hasText: /^\d+$/ })).toHaveCount(0);
  await expect(
    table.getByRole("row").nth(1).getByRole("cell").filter({ hasText: "NC" }).first(),
  ).toBeVisible();

  // Print the grade list and download the Excel file.
  await page.getByRole("button", { name: words["results.print"] }).click();
  const frame = page.frameLocator(`iframe[title='${words["results.print"]}']`);
  await expect(frame.getByText(words["pdf.broadsheet"], { exact: false }).first()).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: words["action.close"] }).last().click();
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: words["results.excel"] }).click();
  expect((await download).suggestedFilename()).toMatch(/^Broadsheet Grade 7A 1st Semester .*\.xlsx$/);
});
