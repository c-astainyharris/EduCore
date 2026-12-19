import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// PLAT-04, PLAT-05 (D71): the EduCore team asks, the school owner allows, the team reads the school
// with a banner saying it is read-only, then leaves.
test("support access: asked by the team, allowed by the owner, read-only, then left", async ({
  page,
  browser,
}) => {
  const reason = `Help with the roll, check ${Date.now().toString(36)}`;

  // 1. The EduCore team asks Sample Hope Academy (SHA) for access.
  await signIn(page, "0770000001", { mfa: true });
  await expect(page.getByRole("heading", { name: words["nav.platformSchools"] })).toBeVisible();
  await page.getByRole("cell", { name: "SHA", exact: true }).click();
  await page.getByRole("button", { name: words["support.ask"] }).click();
  await page.getByLabel(words["support.reason"]).fill(reason);
  await page.getByRole("dialog").getByRole("button", { name: words["support.ask"] }).last().click();
  await expect(page.getByText(words["support.asked"])).toBeVisible();

  // 2. The owner allows it for 2 hours.
  const ownerContext = await browser.newContext();
  const owner = await ownerContext.newPage();
  await signIn(owner, "0770000010", { mfa: true });
  await expect(owner.getByRole("heading", { name: /Good day/ })).toBeVisible();
  await owner.goto("/support-access");
  const card = owner
    .locator("div")
    .filter({ hasText: reason })
    .filter({ has: owner.getByRole("button", { name: words["support.approve"] }) })
    .last();
  await card.getByRole("button", { name: words["support.approve"] }).click();
  await owner.getByRole("dialog").getByRole("button", { name: words["support.approve"] }).click();
  await expect(owner.getByText(words["support.approved"])).toBeVisible();
  await ownerContext.close();

  // 3. The team opens the school: a read-only banner on every page.
  await page.goto("/platform/support");
  await page
    .getByRole("row")
    .filter({ hasText: reason })
    .getByRole("button", { name: words["support.enter"] })
    .click();
  await expect(page.getByRole("status").filter({ hasText: /you can only look/ })).toBeVisible();
  await page.goto("/students");
  await expect(page.getByRole("heading", { name: words["nav.students"] }).first()).toBeVisible();
  await expect(page.getByRole("status").filter({ hasText: /you can only look/ })).toBeVisible();

  // 4. Leaving goes back to the team's pages.
  await page.getByRole("button", { name: words["support.leave"] }).click();
  await expect(page.getByRole("heading", { name: words["nav.platformSupport"] })).toBeVisible();
});
