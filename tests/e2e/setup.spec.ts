import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// Adds a class, gives it subjects and teachers, then stops using it, so the development data stays the same.
test("the principal sets up a class: sections, subjects and teachers (SCH-03, SCH-04, SCH-06)", async ({
  page,
}) => {
  const name = `Grade 12 Test ${Date.now().toString().slice(-5)}`;
  await signIn(page, "0770000011", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();
  await page.goto("/setup/levels");
  const senior = page
    .locator("section, div")
    .filter({ has: page.getByRole("heading", { name: "Senior High" }) })
    .filter({ has: page.getByRole("button", { name: words["setup.addClass"] }) })
    .last();
  await senior.getByRole("button", { name: words["setup.addClass"] }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(words["setup.className"]).fill(name);
  await dialog.getByLabel(words["setup.sections"]).fill("A, B");
  await dialog.getByRole("button", { name: words["action.save"] }).click();
  await page.getByRole("link", { name: new RegExp(`^${name} \\(A, B\\)$`) }).click();
  await expect(page.getByRole("heading", { name, level: 1 })).toBeVisible();

  // Subjects of the class, in report card order.
  await page
    .getByRole("combobox", { name: words["setup.addSubjectToClass"] })
    .selectOption({ label: "Mathematics" });
  await page
    .getByRole("combobox", { name: words["setup.addSubjectToClass"] })
    .selectOption({ label: "English" });
  await page.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByText(words["toast.saved"]).first()).toBeVisible();

  // Teachers: only subjects the class takes are listed.
  await page.getByRole("tab", { name: words["setup.teachers"] }).click();
  await page.getByRole("combobox", { name: "Mathematics" }).selectOption({ label: "Samuel K. Johnson" });
  await page
    .getByRole("combobox", { name: words["setup.classTeacher"] })
    .selectOption({ label: "Samuel K. Johnson" });
  await expect(page.getByRole("combobox", { name: "Biology" })).toHaveCount(0);
  await page.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByText(words["toast.saved"]).first()).toBeVisible();

  // Stop using the class again (it has no students).
  await page.getByRole("button", { name: words["setup.stopUsing"] }).first().click();
  await page.getByRole("dialog").getByRole("button", { name: words["setup.stopUsing"] }).click();
  await expect(page.getByRole("heading", { name: words["nav.levelsClasses"], level: 1 })).toBeVisible();
  await expect(page.getByRole("link", { name: new RegExp(name) })).toHaveCount(0);
});

test("promotion rules show on the Levels page, and the Promotion page waits for yearly results (D62)", async ({
  page,
}) => {
  await signIn(page, "0770000011", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Joseph/ })).toBeVisible();
  await page.goto("/setup/levels");
  await page.getByRole("button", { name: words["promo.rulesButton"] }).first().click();
  await expect(page.getByRole("dialog").getByText(/Repeat if the general average is below 70/)).toBeVisible();
  await page.getByRole("dialog").getByRole("button", { name: words["action.cancel"] }).click();

  await page.locator("aside").getByRole("link", { name: words["nav.promotions"] }).click();
  await page.getByRole("combobox", { name: words["results.class"] }).selectOption({ label: "Grade 7A" });
  await expect(page.getByText(words["promo.notComplete"]).first()).toBeVisible();
});
