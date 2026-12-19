// T12: every route declares a feature code and a permission.
import { describe, expect, it } from "vitest";
import { FEATURE_CODES } from "@educore/shared";
import { ROUTES } from "../src/modules/index.js";

describe("route registry (T12)", () => {
  it("every route declares a feature and a permission", () => {
    const allowedFeatures = new Set<string>([...FEATURE_CODES, "core", "portal", "platform", "public"]);
    for (const r of ROUTES) {
      expect(allowedFeatures.has(r.feature), `${r.method} ${r.path} feature`).toBe(true);
      expect(r.permission, `${r.method} ${r.path} permission`).toBeTruthy();
      expect(r.summary.length, `${r.method} ${r.path} summary`).toBeGreaterThan(5);
    }
  });
  it("no duplicate method + path", () => {
    const keys = ROUTES.map((r) => `${r.method} ${r.path}`);
    expect(new Set(keys).size).toBe(keys.length);
  });
  it("only health, sign-in and the sign-in page's site lookup are public", () => {
    // D72: /site and /site/logo give the school's public sign-in branding, nothing else.
    const allowed = new Set(["/healthz", "/readyz", "/site", "/site/logo"]);
    const pub = ROUTES.filter((r) => r.permission === "public").map((r) => r.path);
    for (const p of pub) expect(p.startsWith("/auth/") || allowed.has(p), p).toBe(true);
  });
  it("only health checks and the site lookup answer on an unknown address (D72)", () => {
    const anyHost = ROUTES.filter((r) => r.anyHost).map((r) => r.path).sort();
    expect(anyHost).toEqual(["/healthz", "/readyz", "/site"]);
  });
});
