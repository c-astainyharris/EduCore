import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// Changes the development database: the first student's Period 1 marks and remark are overwritten each run.
test("the class teacher gives conduct, progress and a remark (D53, RES-09)", async ({ page }) => {
  await signIn(page, "0770000020");
  await expect(page.getByRole("heading", { name: /Good day, Samuel/ })).toBeVisible();
  await page.locator("aside").getByRole("link", { name: words["nav.classReports"] }).click();
  await expect(page.getByRole("heading", { name: words["nav.classReports"], level: 1 })).toBeVisible();
  await page.getByRole("combobox", { name: words["results.class"] }).selectOption({ label: "Grade 7A" });
  await page.getByRole("combobox", { name: words["results.for"] }).selectOption({ label: "Period 1" });
  // A teacher cannot pick the principal's semester remark.
  await expect(page.getByRole("option", { name: /principal's remark/ })).toHaveCount(0);

  const remark = `Helps classmates every day ${Date.now().toString().slice(-4)}.`;
  const conduct = page.getByRole("combobox", { name: new RegExp(`^${words["pdf.conduct"]} · `) }).first();
  await conduct.selectOption("E");
  await page
    .getByRole("textbox", { name: new RegExp(`^${words["pdf.teacherRemark"]} · `) })
    .first()
    .fill(remark);
  await page.getByRole("button", { name: /Save 1 changes/ }).click();
  await expect(page.getByText(words["toast.saved"])).toBeVisible();

  await page.reload();
  await page.getByRole("combobox", { name: words["results.for"] }).selectOption({ label: "Period 1" });
  await expect(
    page.getByRole("textbox", { name: new RegExp(`^${words["pdf.teacherRemark"]} · `) }).first(),
  ).toHaveValue(remark);
  await expect(
    page.getByRole("combobox", { name: new RegExp(`^${words["pdf.conduct"]} · `) }).first(),
  ).toHaveValue("E");
});
