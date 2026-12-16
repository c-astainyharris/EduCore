import { expect, test, type Page } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

/** Picks the first option whose text starts with the given words. */
async function choose(page: Page, label: string, startsWith: string) {
  const select = page
    .getByRole("dialog")
    .getByRole("combobox", { name: label })
    .or(page.getByRole("main").getByRole("combobox", { name: label }));
  await expect
    .poll(() =>
      select
        .first()
        .locator("option")
        .evaluateAll((o, p) => o.some((x) => x.textContent?.trim().startsWith(p as string)), startsWith),
    )
    .toBe(true);
  const value = await select
    .first()
    .locator("option")
    .evaluateAll(
      (opts, p) =>
        (opts as { textContent: string | null; value?: string }[]).find((o) =>
          o.textContent?.trim().startsWith(p as string),
        )?.value,
      startsWith,
    );
  await select.first().selectOption(value!);
}

// Admits a new student, then changes details, class and parents, and records leaving and coming back.
// Changes the development database; the student ends the test as left, so class lists stay the same.
// The student is checked in both the normal list and the list with students who left.
test("the principal changes a student's details, class and parents, and records leaving (STU-07..11)", async ({
  page,
}) => {
  const first = `Esther${Date.now().toString().slice(-5)}`;
  const phone = `0886 ${Date.now().toString().slice(-6, -3)} ${Date.now().toString().slice(-3)}`;
  await signIn(page, "0770000011", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();

  // Admit
  await page.goto("/students/new");
  await page.getByLabel(words["form.firstName"]).fill(first);
  await page.getByLabel(words["form.lastName"]).fill("Gbowee");
  await page.getByLabel(words["form.dateOfBirth"]).fill("2012-05-20");
  await choose(page, words["form.class"], "Grade 9");
  await page.getByLabel(words["form.parentName"]).fill("Comfort Gbowee");
  await page.getByLabel(words["form.relationship"]).fill("Mother");
  await page.getByLabel(words["form.parentPhone"]).fill("+231886" + Date.now().toString().slice(-6));
  await page.getByRole("button", { name: words["students.sendForApproval"] }).click();
  await choose(page, words["students.chooseSection"], "Grade 9");
  const dup = page.getByLabel(words["students.notDuplicate"]);
  if (await dup.isVisible()) await dup.check();
  await page.getByRole("button", { name: words["action.approve"] }).click();
  await expect(page.getByRole("heading", { name: `${first} Gbowee` })).toBeVisible();

  // Change details: a new last name needs a reason
  await page.getByRole("button", { name: words["students.changeDetails"] }).click();
  let dialog = page.getByRole("dialog");
  await dialog.getByLabel(words["form.lastName"]).fill("Gbowee-Kollie");
  await expect(dialog.getByRole("button", { name: words["action.save"] })).toBeDisabled();
  await dialog.getByLabel(words["students.whyLegalChange"]).fill("Birth certificate shows both names");
  await dialog.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByRole("heading", { name: `${first} Gbowee-Kollie` })).toBeVisible();

  // Move to another grade on the first day: fixes the placement, needs a reason
  await page.getByRole("button", { name: words["students.move"] }).click();
  dialog = page.getByRole("dialog");
  await choose(page, words["students.moveTo"], "Grade 8");
  await expect(dialog.getByText(words["students.otherClassWarning"])).toBeVisible();
  await dialog.getByLabel(words["students.whyOtherClass"]).fill("Placement test showed Grade 8 level");
  await dialog.getByRole("button", { name: words["students.move"] }).click();
  await expect(page.getByText(words["students.placementFixed"])).toBeVisible();
  await expect(page.getByText("Grade 8", { exact: true }).first()).toBeVisible();

  // Add a second parent
  await page.getByRole("tab", { name: words["students.parents"] }).click();
  await page.getByRole("button", { name: words["students.addParent"] }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel(words["form.parentName"]).fill("Moses Gbowee");
  await dialog.getByLabel(words["form.relationship"]).fill("Father");
  await dialog.getByLabel(words["form.parentPhone"]).fill(phone);
  await dialog.getByLabel(words["students.whyAddParent"]).fill("Father pays the fees this year");
  await dialog.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByText("Moses Gbowee")).toBeVisible();

  // Leaves the school (coming back is checked in the API tests: it must be after the last day)
  await page.getByRole("tab", { name: words["students.details"] }).click();
  await page.getByRole("button", { name: words["students.leaves"] }).click();
  dialog = page.getByRole("dialog");
  await dialog.getByLabel(words["students.leaveKind"]).selectOption("transferred");
  await dialog.getByLabel(words["students.destination"]).fill("Ricks Institute");
  await dialog.getByLabel(words["students.leaveReason"]).fill("Moved to a boarding school instead");
  await dialog.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByRole("button", { name: words["students.comesBack"] })).toBeVisible();

  // Gone from the normal list, found when showing students who left
  await page.goto("/students");
  const searched = page.waitForResponse((r) => r.url().includes(`q=${first}`));
  await page.getByPlaceholder(words["students.search"]).fill(first);
  await searched;
  await expect(page.getByRole("row", { name: new RegExp(first) })).toHaveCount(0);
  await page.getByLabel(words["students.showLeft"]).check();
  await expect(
    page
      .getByRole("row", { name: new RegExp(first) })
      .locator("visible=true")
      .or(page.getByText(new RegExp(first)).locator("visible=true"))
      .first(),
  ).toContainText(words["status.transferred"]);
});
