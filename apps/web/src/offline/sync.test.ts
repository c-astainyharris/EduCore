import "fake-indexeddb/auto";
import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/services/api";
import { outbox, resetDbForTests } from "./db";
import { keepMine, queueRoll, syncOnce } from "./sync";

const roll = (userId: string, date: string) =>
  queueRoll({
    userId,
    sectionId: "s1",
    sectionLabel: "Grade 7A",
    date,
    baseVersion: 0,
    capturedAt: `${date}T08:00:00Z`,
    records: [{ studentId: "a", status: "present", reason: null }],
  });

describe("offline outbox (16.3)", () => {
  beforeEach(async () => {
    await resetDbForTests();
    await new Promise((done) => {
      const req = indexedDB.deleteDatabase("educore-offline");
      req.onsuccess = req.onerror = () => done(null);
    });
  });

  it("sends oldest first and removes applied rolls", async () => {
    await roll("u1", "2026-12-10");
    await roll("u1", "2026-12-09");
    const sent: string[] = [];
    await syncOnce("u1", async (i) => {
      sent.push(i.date);
      return { result: "applied", version: 1 };
    });
    expect(sent).toEqual(["2026-12-09", "2026-12-10"]);
    expect(await outbox("u1")).toEqual([]);
  });

  it("keeps rolls and retries later on network errors", async () => {
    await roll("u1", "2026-12-10");
    await syncOnce(
      "u1",
      async () => {
        throw new ApiError("NETWORK", "offline", 0);
      },
      1000,
    );
    const [item] = await outbox("u1");
    expect(item!.state).toBe("pending");
    expect(item!.nextAttemptAt).toBe(6000);
  });

  it("moves a version conflict to the conflict list; keep mine resends on the server version", async () => {
    await roll("u1", "2026-12-10");
    await syncOnce("u1", async () => {
      throw new ApiError("VERSION_CONFLICT", "x", 409, undefined, undefined, {
        server: { version: 3, records: [] },
      });
    });
    const [c] = await outbox("u1");
    expect(c!.state).toBe("conflict");
    await keepMine(c!);
    const [again] = await outbox("u1");
    expect(again!.state).toBe("pending");
    expect(again!.baseVersion).toBe(3);
    expect(again!.operationId).not.toBe(c!.operationId);
  });

  it("a switched-off feature goes to the failed list and is not retried", async () => {
    await roll("u1", "2026-12-10");
    await syncOnce("u1", async () => {
      throw new ApiError("FEATURE_OFF", "off", 403);
    });
    expect((await outbox("u1"))[0]!.state).toBe("failed");
  });

  it("another user on the same phone never sees the first user's rolls", async () => {
    await roll("u1", "2026-12-10");
    expect(await outbox("u2")).toEqual([]);
  });
});
