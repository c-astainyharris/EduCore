import { expect, test } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// D72: each school has its own address with its own sign-in branding. Browsers send *.localhost
// to this computer, so sha.localhost and rms.localhost reach the same preview server.
const base = new URL(process.env.E2E_BASE_URL ?? "http://localhost:5173");
const at = (label: string, path = "/sign-in") => `${base.protocol}//${label}.localhost:${base.port}${path}`;

test("two schools on their own addresses show their own sign-in branding", async ({ page }) => {
  await page.goto(at("sha"));
  await expect(page.getByRole("heading", { name: "Sign in to Sample Hope Academy" })).toBeVisible();
  await expect(page.locator("[data-template=split]")).toBeVisible();
  await expect(page.getByText("Welcome to Sample Hope Academy")).toBeVisible();
  await expect(page.getByText("Learning for life")).toBeVisible();

  await page.goto(at("rms"));
  await expect(page.getByRole("heading", { name: "Sign in to Riverside Model School" })).toBeVisible();
  await expect(page.locator("[data-template=banner]")).toBeVisible();
  await expect(page.getByText("Riverside families, welcome")).toBeVisible();

  // The platform address keeps the EduCore page.
  await page.goto("/sign-in");
  await expect(page.getByRole("heading", { name: words["auth.signInTitle"] })).toBeVisible();
});

test("an unknown address shows a plain message and no sign-in form", async ({ page }) => {
  await page.goto(at("no-such-school"));
  await expect(page.getByRole("heading", { name: words["site.unknownTitle"] })).toBeVisible();
  await expect(page.getByLabel(words["auth.password"])).toHaveCount(0);
});

test("a member of another school cannot sign in on this school's address", async ({ page }) => {
  await signIn(page, "0770000060", { path: at("sha") });
  await expect(page.getByText(words["error.UNAUTHENTICATED"])).toBeVisible();
});

test("the owner signs in on the school's address and changes the sign-in page with a preview", async ({
  page,
  browser,
}) => {
  await signIn(page, "0770000010", { path: at("sha"), mfa: true });
  await expect(page.getByRole("heading", { name: /Good day/ })).toBeVisible();
  // No school chooser on a school's address, and the session stays on it.
  expect(new URL(page.url()).hostname).toBe("sha.localhost");

  await page.goto(at("sha", "/setup/branding"));
  await expect(page.getByRole("heading", { name: words["branding.title"] })).toBeVisible();
  await expect(page.getByTestId("school-address")).toHaveText("sha.localhost");
  const preview = page.getByTestId("branding-preview");
  await expect(preview.locator("[data-template=split]")).toBeVisible();

  await page.getByRole("radio", { name: new RegExp(words["branding.layout.banner"]) }).click();
  await page.getByRole("radio", { name: words["branding.color.teal"] }).click();
  await page.getByLabel(words["branding.welcomeTitle"]).fill("Hello, Sample Hope families");
  await expect(preview.locator("[data-template=banner]")).toBeVisible();
  await expect(preview.getByText("Hello, Sample Hope families")).toBeVisible();
  await page.getByLabel(words["form.reason"]).first().fill("New look for the new term");
  await page.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByText(words["branding.saved"])).toBeVisible();

  // Anyone opening the address now sees the new page.
  const visitor = await (await browser.newContext()).newPage();
  await visitor.goto(at("sha"));
  await expect(visitor.locator("[data-template=banner]")).toBeVisible();
  await expect(visitor.getByText("Hello, Sample Hope families")).toBeVisible();
  await visitor.context().close();

  // Put the seeded look back for the other tests.
  await page.getByRole("radio", { name: new RegExp(words["branding.layout.split"]) }).click();
  await page.getByRole("radio", { name: words["branding.color.blue"] }).click();
  await page.getByLabel(words["branding.welcomeTitle"]).fill("Welcome to Sample Hope Academy");
  await page.getByLabel(words["form.reason"]).first().fill("Back to the usual look");
  await page.getByRole("button", { name: words["action.save"] }).click();
  await expect(page.getByText(words["branding.saved"]).last()).toBeVisible();
});
