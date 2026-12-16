import { describe, expect, it } from "vitest";
import { displayPhone, normalisePhone } from "./phone.js";

describe("Liberian phone numbers", () => {
  it("accepts the ways people type them", () => {
    for (const raw of ["0770 123 456", "0770-123-456", "231770123456", "+231770123456", " 0770123456 "])
      expect(normalisePhone(raw)).toBe("+231770123456");
    expect(normalisePhone("0886123456")).toBe("+231886123456");
  });
  it("refuses text that is not a phone number", () => {
    expect(normalisePhone("hello")).toBeNull();
    expect(normalisePhone("12345")).toBeNull();
  });
  it("shows numbers the local way", () => {
    expect(displayPhone("+231770123456")).toBe("0770 123 456");
    expect(displayPhone("+14155550100")).toBe("+14155550100");
  });
});
