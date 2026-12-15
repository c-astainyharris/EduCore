import { describe, expect, it } from "vitest";
import { en } from "./en.js";
import { checkWords, findBannedWords } from "./check.js";
import { t } from "./index.js";
import { ERROR_CODES } from "../errors.js";

describe("plain English (17, NFR-18)", () => {
  it("every word resource passes the check", () => {
    expect(checkWords(en)).toEqual([]);
  });
  it("finds banned words but allows 'Parent or guardian'", () => {
    expect(findBannedWords("Please submit the marksheet")).toEqual(["marksheet", "submit"]);
    expect(findBannedWords("Parent or guardian name")).toEqual([]);
    expect(findBannedWords("Ask the Bursar")).toEqual(["bursar"]);
  });
  it("every error code has a message", () => {
    for (const code of ERROR_CODES) expect(en).toHaveProperty(`error.${code}`);
  });
  it("fills placeholders", () => {
    expect(t("attendance.presentCount", { present: 30, absent: 2 })).toBe("30 present, 2 absent");
  });
});
