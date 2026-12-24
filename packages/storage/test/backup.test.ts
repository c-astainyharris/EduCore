// Backup encryption and retention (spec 21.4; D68).
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import {
  backupKeyPair,
  backupsToDelete,
  decryptBackup,
  encryptBackup,
  LocalFileStore,
} from "../src/index.js";

const keys = backupKeyPair();

describe("backup encryption", () => {
  // RSA-OAEP per 64 KB chunk is slow on busy machines; give it room.
  it("opens with the private key, for small and multi-chunk files", () => {
    for (const size of [0, 10, 64 * 1024, 64 * 1024 + 1, 300_000]) {
      const data = randomBytes(size);
      const enc = encryptBackup(data, keys.publicKey);
      expect(enc.subarray(0, 11).toString()).toBe("EDUCOREBK1\n");
      expect(enc.includes(data.subarray(0, Math.min(32, size))) && size > 0).toBe(false);
      expect(decryptBackup(enc, keys.privateKey)).toEqual(data);
    }
  }, 30_000);

  it("will not open with another key, or when changed or cut off", () => {
    const data = randomBytes(200_000);
    const enc = encryptBackup(data, keys.publicKey);
    expect(() => decryptBackup(enc, backupKeyPair().privateKey)).toThrow();
    const changed = Buffer.from(enc);
    changed[changed.length - 500]! ^= 1;
    expect(() => decryptBackup(changed, keys.privateKey)).toThrow("damaged");
    // Cut at a chunk boundary: the remaining chunks all decrypt, but the last is not marked last.
    const headerLen = 11 + 4 + enc.readUInt32BE(11);
    const cut = enc.subarray(0, headerLen + 2 * (64 * 1024 + 16));
    expect(() => decryptBackup(cut, keys.privateKey)).toThrow("damaged");
    expect(() => decryptBackup(Buffer.from("PGDMP..."), keys.privateKey)).toThrow("Not an EduCore backup");
  }, 30_000);
});

describe("which backups to keep", () => {
  it("keeps 30 days and the first backup of 12 months", () => {
    const names: string[] = [];
    const start = Date.UTC(2025, 0, 1, 2, 0);
    for (let d = 0; d < 500; d++) names.push(`${new Date(start + d * 86_400_000).toISOString()}.dump.enc`);
    const gone = new Set(backupsToDelete(names));
    const kept = names.filter((n) => !gone.has(n)).sort();
    const last = names.at(-1)!;
    expect(kept).toContain(last);
    expect(kept.filter((n) => n >= names.at(-30)!)).toHaveLength(30);
    const monthly = kept.filter((n) => n.slice(8, 10) === "01");
    expect(monthly.length).toBeGreaterThanOrEqual(12);
    expect(kept.length).toBeLessThanOrEqual(30 + 12);
    // Twelve different months are covered by the monthly copies.
    expect(new Set(monthly.map((n) => n.slice(0, 7))).size).toBe(12);
  });
  it("keeps everything while there are few", () => {
    expect(
      backupsToDelete(["2026-12-01T02:00:00.000Z.dump.enc", "2026-12-02T02:00:00.000Z.dump.enc"]),
    ).toEqual([]);
  });
});

describe("local store listing", () => {
  let dir = "";
  afterAll(async () => {
    if (dir) await rm(dir, { recursive: true, force: true });
  });
  it("lists and removes under a prefix", async () => {
    dir = await mkdtemp(path.join(tmpdir(), "educore-bk-"));
    const s = new LocalFileStore(dir, "x".repeat(32));
    await s.put("backups/2026-12-01.enc", Buffer.from("a"));
    await s.put("backups/2026-12-02.enc", Buffer.from("b"));
    await s.put("schools/x/receipt/a.pdf", Buffer.from("c"));
    expect(await s.list("backups/")).toEqual(["backups/2026-12-01.enc", "backups/2026-12-02.enc"]);
    await s.remove("backups/2026-12-01.enc");
    expect(await s.list("backups/")).toEqual(["backups/2026-12-02.enc"]);
    expect(await new LocalFileStore(path.join(dir, "none"), "x".repeat(32)).list("backups/")).toEqual([]);
  });
});
