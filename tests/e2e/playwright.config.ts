// End-to-end checks in a real browser against a running stack (API + web on seeded dev data).
// Start first:  pnpm dev:api   and   pnpm dev:web   (or the built versions).
// Then:         pnpm test:e2e
// First time:   pnpm exec playwright install chromium   (or set PW_CHANNEL=chrome to use installed Chrome)
import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: ".",
  testMatch: /.*\.spec\.ts/,
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    trace: "retain-on-failure",
    ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
  },
  projects: [
    {
      name: "desktop",
      testIgnore: /phone\.spec\.ts|tablet\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}),
      },
    },
    {
      name: "phone",
      use: { ...devices["Pixel 5"], ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) },
      testMatch: /phone\.spec\.ts/,
    },
    {
      name: "tablet",
      use: { ...devices["iPad Pro"], ...(process.env.PW_CHANNEL ? { channel: process.env.PW_CHANNEL } : {}) },
      testMatch: /tablet\.spec\.ts/,
    },
  ],
});
