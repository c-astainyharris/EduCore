import { expect, test, type Page } from "@playwright/test";
import { signIn, words } from "./helpers.ts";

// Runs when the preview server sends the production headers from deploy/Caddyfile
// (E2E_HEADERS=deploy; D68). Every screen visited must work with no security-policy violation.
test.skip(process.env.E2E_HEADERS !== "deploy", "needs E2E_HEADERS=deploy");

async function watch(page: Page) {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (/Content Security Policy|Refused to/i.test(m.text())) problems.push(m.text());
  });
  // Runs in the page: report every blocked load to the console, where it is caught above.
  await page.addInitScript(
    `document.addEventListener("securitypolicyviolation", (e) => console.error("Refused to load: " + e.violatedDirective + " " + e.blockedURI));`,
  );
  return problems;
}

test("the production security headers are sent", async ({ page }) => {
  const res = await page.goto("/");
  const h = res!.headers();
  expect(h["content-security-policy"]).toContain("script-src 'self';");
  expect(h["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(h["strict-transport-security"]).toBe("max-age=31536000; includeSubDomains");
  expect(h["x-content-type-options"]).toBe("nosniff");
  expect(h["referrer-policy"]).toBe("same-origin");
  expect(h["x-frame-options"]).toBe("DENY");
});

test("main screens and a receipt print view run with no policy violation", async ({ page }) => {
  const problems = await watch(page);
  await signIn(page, "0770000014", { mfa: true });
  await expect(page.getByRole("heading", { name: /Good day/ })).toBeVisible();
  await page.goto("/students");
  await expect(page.getByRole("heading", { name: words["nav.students"] }).first()).toBeVisible();
  await page.goto("/fees");
  await page.getByPlaceholder(words["money.findStudent"]).fill("Hawa");
  await page
    .getByRole("button", { name: /Hawa .*Sirleaf/ })
    .first()
    .click();
  await page.getByRole("button", { name: words["money.receipt"] }).locator("visible=true").first().click();
  const frame = page.frameLocator(`iframe[title='${words["money.receipt"]}']`);
  await expect(frame.getByText(/Hawa/).first()).toBeVisible();
  expect(problems).toEqual([]);
});
