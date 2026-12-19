// Changing your own password (AUTH-02, AUTH-09), the password rules and security-code key
// rotation (D70). The parent account's password is put back afterwards.
import { createCipheriv, randomBytes } from "node:crypto";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEV_PASSWORD } from "../../../prisma/seed/constants.js";
import { COMMON_PASSWORD_COUNT, isWeakPassword } from "../src/security/passwords.js";
import { decryptSecret, encryptSecret, keyId, storedKeyId } from "../src/security/mfa.js";
import { adminSql, PHONES, signIn } from "./helpers.js";

describe("password rules (AUTH-02, D70)", () => {
  it("refuses short, common and easily guessed passwords", () => {
    expect(COMMON_PASSWORD_COUNT).toBeGreaterThan(40_000);
    for (const p of [
      "short1",
      "password1234",
      "Password123!",
      "qwertyuiop1",
      "1234567890a",
      "aaaaaaaaaaaa",
      "abc123abc123",
      "iloveyou2026",
      "liberia12345",
      "school12345",
      // Local words count too: a city or the country with a year is easy to guess here.
      "monrovia2026",
      "liberia2026",
    ])
      expect(isWeakPassword(p), p).toBe(true);
  });
  it("refuses the person's own name and phone digits", () => {
    expect(isWeakPassword("Samuel-Kollie-99", ["Samuel", "Kollie"])).toBe(true);
    expect(isWeakPassword("my0000020pass!", ["0000020"])).toBe(true);
  });
  it("accepts reasonable passwords", () => {
    for (const p of [
      "Monrovia@2026",
      "Sinkor-garden-7",
      "mango tree 44",
      "Plantain-chips-2027",
      DEV_PASSWORD,
    ])
      expect(isWeakPassword(p), p).toBe(false);
  });
});

describe("security-code key rotation (D70)", () => {
  const oldKey = randomBytes(32).toString("hex");
  const newKey = randomBytes(32).toString("hex");
  it("labels secrets with their key and reads with the current or the previous key", () => {
    const stored = encryptSecret("JBSWY3DPEHPK3PXP", oldKey);
    expect(storedKeyId(stored)).toBe(keyId(oldKey));
    expect(decryptSecret(stored, [newKey, oldKey])).toBe("JBSWY3DPEHPK3PXP");
    expect(() => decryptSecret(stored, [newKey])).toThrow("MFA_ENCRYPTION_KEY_PREVIOUS");
  });
  it("still reads the older unlabelled format with either key", () => {
    // v1, as written before D70.
    const iv = randomBytes(12);
    const c = createCipheriv("aes-256-gcm", Buffer.from(oldKey, "hex"), iv);
    const enc = Buffer.concat([c.update("SECRETV1", "utf8"), c.final()]);
    const v1 = `v1:${iv.toString("base64")}:${c.getAuthTag().toString("base64")}:${enc.toString("base64")}`;
    expect(storedKeyId(v1)).toBeNull();
    expect(decryptSecret(v1, [newKey, oldKey])).toBe("SECRETV1");
    expect(() => decryptSecret(v1, [newKey])).toThrow("No set key");
  });
});

describe("change own password (AUTH-02, AUTH-09)", () => {
  let savedHash = "";
  beforeAll(async () => {
    const [u] = await adminSql<{ password_hash: string }>(
      `SELECT password_hash FROM users WHERE phone = '+231770000050'`,
    );
    savedHash = u!.password_hash;
  });
  afterAll(async () => {
    await adminSql(`UPDATE users SET password_hash = $1 WHERE phone = '+231770000050'`, [savedHash]);
  });

  it("needs the current password and a strong, new one", async () => {
    const a = await signIn(PHONES.parent);
    const wrong = await a.post("/auth/password", { current: "not-my-password", next: "Cassava-leaf-2027" });
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.fields.current).toBe("This is not your current password.");
    const same = await a.post("/auth/password", { current: DEV_PASSWORD, next: DEV_PASSWORD });
    expect(same.body.error.fields.next).toBe("Choose a password you do not use now.");
    const weak = await a.post("/auth/password", { current: DEV_PASSWORD, next: "Password123!" });
    expect(weak.status).toBe(400);
    expect(weak.body.error.code).toBe("PASSWORD_WEAK");
  });

  it("changes it, signs out other devices, and keeps this one with a new session", async () => {
    const here = await signIn(PHONES.parent);
    const other = await signIn(PHONES.parent);
    const res = await here.post("/auth/password", { current: DEV_PASSWORD, next: "Cassava-leaf-2027" });
    expect(res.status).toBe(200);
    expect(res.body.csrfToken).toBeTruthy();
    expect((await here.get("/auth/me")).status).toBe(200);
    expect((await other.get("/auth/me")).status).toBe(401);
    const [a] = await adminSql<{ action: string }>(
      `SELECT action FROM audit_logs WHERE action = 'auth.password_change' ORDER BY created_at DESC LIMIT 1`,
    );
    expect(a!.action).toBe("auth.password_change");
  });

  it("stops after 5 wrong tries in 15 minutes", async () => {
    // Another account, so the tries above do not count; its password is never changed.
    const t = await signIn(PHONES.teacherScience);
    const codes: number[] = [];
    for (let i = 0; i < 6; i++)
      codes.push((await t.post("/auth/password", { current: "nope", next: "Cassava-leaf-2028" })).status);
    expect(codes).toEqual([400, 400, 400, 400, 400, 429]);
  });
});
