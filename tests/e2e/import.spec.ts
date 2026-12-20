import { createRequire } from "node:module";
import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// exceljs lives in the API package; the file is built the same way a school's Excel file is read.
const require = createRequire(new URL("../../apps/api/package.json", import.meta.url));
interface Sheet {
  addRow(values: string[]): unknown;
}
const ExcelJS = require("exceljs") as {
  Workbook: new () => { addWorksheet(name: string): Sheet; xlsx: { writeBuffer(): Promise<ArrayBuffer> } };
};

async function workbook(first: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet("Students");
  ws.addRow([
    "Student number",
    "First name*",
    "Middle name",
    "Last name*",
    "Date of birth*",
    "Sex*",
    "Class*",
    "Nationality",
    "Parent 1 name*",
    "Parent 1 relationship*",
    "Parent 1 phone*",
  ]);
  ws.addRow([
    "",
    first,
    "",
    "Browserimport",
    "03/04/2015",
    "F",
    "Grade 5",
    "Liberian",
    "Grace Browserimport",
    "Mother",
    "0886 777 101",
  ]);
  ws.addRow([
    "",
    "Nobody",
    "",
    "Browserimport",
    "31/02/2015",
    "M",
    "Grade 5",
    "",
    "Grace Browserimport",
    "Mother",
    "0886 777 101",
  ]);
  return Buffer.from(await wb.xlsx.writeBuffer());
}

// Adds one student to Grade 5 of the development school each run (a new name each time).
test("a filled template is checked row by row, then only the good rows are added (STU-15, STU-16)", async ({
  page,
}) => {
  await signIn(page, "0770000011", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();
  await page.goto("/students");
  await page.getByRole("link", { name: words["import.open"] }).click();
  await expect(page.getByRole("heading", { name: words["import.title"] })).toBeVisible();

  const first = `Imp${Date.now().toString(36)}`;
  await page.getByLabel(words["import.chooseFile"]).setInputFiles({
    name: "register.xlsx",
    mimeType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    buffer: await workbook(first),
  });

  // Nothing is saved yet: one new row, one row with a problem that names the row and column.
  await expect(page.getByText(words["import.step3"])).toBeVisible();
  const problems = page.locator("table").filter({ hasText: words["import.problem"] });
  await expect(problems.getByRole("cell", { name: "3", exact: true })).toBeVisible();
  await expect(problems.getByRole("cell", { name: "Date of birth" })).toBeVisible();
  await expect(
    problems.getByText("This date of birth cannot be right").or(problems.getByText(/day\/month\/year/)),
  ).toBeVisible();

  await page.getByRole("button", { name: words["import.confirm"].replace("{n}", "1") }).click();
  await expect(page.getByText(words["import.done"], { exact: true })).toBeVisible();

  // The new student is now in the list, in Grade 5.
  await page.goto(`/students?q=${first}`);
  await page
    .getByRole("searchbox")
    .or(page.getByPlaceholder(/search/i))
    .first()
    .fill(first);
  await expect(page.getByText(new RegExp(`${first}.*Browserimport`)).first()).toBeVisible();
});
