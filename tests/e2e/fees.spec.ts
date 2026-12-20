import { expect, test, type Page } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

async function chooseOption(page: Page, label: string, startsWith: string) {
  const select = page.getByRole("combobox", { name: label });
  await expect
    .poll(() =>
      select
        .locator("option")
        .evaluateAll((o, p) => o.some((x) => x.textContent?.trim().startsWith(p as string)), startsWith),
    )
    .toBe(true);
  const value = await select
    .locator("option")
    .evaluateAll(
      (opts, prefix) =>
        (opts as { textContent: string | null; value?: string }[]).find((o) =>
          o.textContent?.trim().startsWith(prefix as string),
        )?.value,
      startsWith,
    );
  await select.selectOption(value!);
}

// Adds a fee structure and bills Grade 10 (changes the development database).
test("the Finance Officer sets a fee and bills a class (FIN-01, FIN-02)", async ({ page }) => {
  const name = `Grade 10 lab fee ${Date.now().toString().slice(-5)}`;
  await signIn(page, "0770000014", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day, Emmanuel/ })).toBeVisible();

  await page.locator("aside").getByRole("link", { name: words["nav.feeSetup"] }).click();
  await page.getByRole("button", { name: words["fees.newStructure"] }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel(words["fees.structureName"]).fill(name);
  await chooseOption(page, words["fees.covers"], "Grade 10");
  await dialog.getByLabel(words["fees.lineName"]).first().fill("Science lab");
  await dialog.getByLabel(words["form.amount"]).first().fill("25.00");
  await dialog.getByLabel(words["money.dueOn"]).first().fill("2027-02-01");
  await expect(dialog.getByText("US$25.00")).toBeVisible();
  await dialog.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible();

  await page.locator("aside").getByRole("link", { name: words["nav.bills"] }).click();
  await chooseOption(page, words["portalAcc.class"], "Grade 10");
  await chooseOption(page, words["fees.structure"], name);
  await page.getByRole("button", { name: words["fees.makeBills"] }).click();
  await page.getByRole("dialog").getByRole("button", { name: words["fees.makeBills"] }).click();
  await expect(page.getByText(/Bills made: \d+\./)).toBeVisible();
  await expect(page.getByRole("cell", { name: "US$25.00" }).locator("visible=true").first()).toBeVisible();

  // Clicking a bill opens that student's statement.
  await page.getByRole("row").filter({ hasText: "US$25.00" }).locator("visible=true").first().click();
  await expect(page).toHaveURL(/\/fees\?student=/);
  await expect(page.getByRole("heading", { name: words["money.bills"], exact: true })).toBeVisible();
});

test("a receipt can be printed from a student's payments (FIN-07)", async ({ page }) => {
  await signIn(page, "0770000014", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day/ })).toBeVisible();
  await page.goto("/fees");
  await page.getByPlaceholder(words["money.findStudent"]).fill("Hawa");
  await page
    .getByRole("button", { name: /Hawa .*Sirleaf/ })
    .first()
    .click();
  await page.getByRole("button", { name: words["money.receipt"] }).locator("visible=true").first().click();
  const frame = page.frameLocator(`iframe[title='${words["money.receipt"]}']`);
  await expect(frame.getByText(/Hawa/).first()).toBeVisible();
  await expect(page.getByRole("button", { name: words["action.printA4"] })).toBeVisible();
});

// Needs the worker running: it makes the PDF with Chromium (D67).
test("a receipt PDF is kept and downloads through a short link (FIN-07, D67)", async ({ page }) => {
  await signIn(page, "0770000014", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day/ })).toBeVisible();
  await page.goto("/fees");
  await page.getByPlaceholder(words["money.findStudent"]).fill("Hawa");
  await page
    .getByRole("button", { name: /Hawa .*Sirleaf/ })
    .first()
    .click();
  const button = page
    .getByRole("button", { name: words["action.downloadPdf"] })
    .locator("visible=true")
    .first();
  // The first ask may find the PDF still being made; the worker makes it within seconds.
  let download = null;
  for (let i = 0; i < 10 && !download; i++) {
    const wait = page.waitForEvent("download", { timeout: 3000 }).catch(() => null);
    await button.click();
    download = await wait;
  }
  expect(download).not.toBeNull();
  expect(download!.suggestedFilename()).toMatch(/^Receipt RCP-\d{6}\.pdf$/);
  const path = await download!.path();
  const { readFileSync } = await import("node:fs");
  expect(readFileSync(path).subarray(0, 5).toString()).toBe("%PDF-");
});
