// Host normalisation, label rules and approved colours (D72; docs/domain-management.md).
import { describe, expect, it } from "vitest";
import {
  BRAND_COLORS,
  brandingUpdateSchema,
  CUSTOM_DOMAINS_RELEASED,
  labelProblem,
  normaliseHost,
  suggestLabel,
} from "./domains.js";

describe("normaliseHost", () => {
  it("lower-cases, drops the port and one trailing dot", () => {
    expect(normaliseHost("SHA.EduCore.LR")).toBe("sha.educore.lr");
    expect(normaliseHost("sha.localhost:5173")).toBe("sha.localhost");
    expect(normaliseHost("sha.educore.lr.")).toBe("sha.educore.lr");
    expect(normaliseHost("xn--bcher-kva.example")).toBe("xn--bcher-kva.example");
    expect(normaliseHost("127.0.0.1:4000")).toBe("127.0.0.1");
  });
  it("refuses anything malformed", () => {
    for (const bad of [
      undefined,
      "",
      "sha.localhost:0",
      "sha.localhost:65536",
      "sha.localhost:80:80",
      "sha.localhost:abc",
      "[::1]:443",
      "sha localhost",
      "sha.localhost,evil.example",
      "user@sha.localhost",
      "sha.localhost/path",
      "sha\\localhost",
      "sha_x.localhost",
      "-sha.localhost",
      "sha-.localhost",
      "sha..localhost",
      ".sha.localhost",
      "bücher.example",
      `${"a".repeat(64)}.example`,
      `${"a.".repeat(130)}example`,
    ]) {
      expect(normaliseHost(bad), String(bad)).toBeNull();
    }
  });
});

describe("subdomain labels", () => {
  it("allows 3–63 small letters, numbers and dashes, not reserved", () => {
    expect(labelProblem("sha")).toBeNull();
    expect(labelProblem("st-hope-2")).toBeNull();
    for (const l of ["ab", "Sha", "-sha", "sha-", "sh_a", "xn--abc", "a".repeat(64)])
      expect(labelProblem(l), l).toBe("invalid");
    for (const l of ["www", "admin", "api", "app", "portal", "internal"])
      expect(labelProblem(l), l).toBe("reserved");
  });
  it("suggests a usable label from any code", () => {
    for (const code of ["SHA", "WWW", "AB", "X_Y", "API"])
      expect(labelProblem(suggestLabel(code)), code).toBeNull();
  });
  it("custom domains are not released", () => {
    expect(CUSTOM_DOMAINS_RELEASED).toBe(false);
  });
});

/** WCAG relative luminance contrast with white. */
function contrastWithWhite(hex: string): number {
  const ch = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
  const lin = ch.map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const L = 0.2126 * lin[0]! + 0.7152 * lin[1]! + 0.0722 * lin[2]!;
  return 1.05 / (L + 0.05);
}

describe("approved colours and branding input", () => {
  it("every colour has at least 4.5:1 contrast with white text", () => {
    for (const [name, hex] of Object.entries(BRAND_COLORS))
      expect(contrastWithWhite(hex), name).toBeGreaterThanOrEqual(4.5);
  });
  it("accepts plain text only and turns empty text into nothing", () => {
    const base = { template: "split", color: "blue", showMotto: true, reason: "New term look" };
    const ok = brandingUpdateSchema.parse({ ...base, welcomeTitle: "  Welcome   back ", welcomeMessage: "" });
    expect(ok.welcomeTitle).toBe("Welcome back");
    expect(ok.welcomeMessage).toBeNull();
    expect(
      brandingUpdateSchema.safeParse({ ...base, welcomeTitle: "<b>Hi</b>", welcomeMessage: null }).success,
    ).toBe(false);
    expect(
      brandingUpdateSchema.safeParse({ ...base, color: "#ff00ff", welcomeTitle: null, welcomeMessage: null })
        .success,
    ).toBe(false);
  });
});
