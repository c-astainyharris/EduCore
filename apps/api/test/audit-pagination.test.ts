import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";
import { uuidv7 } from "@educore/shared";

describe("audit log pagination", () => {
  it("paginates and filters tenant audit records on the server", async () => {
    const owner = await signIn(PHONES.owner);
    const school = await adminSql<{ id: string }>("SELECT id FROM schools WHERE code = 'SHA'");
    const schoolId = school[0]!.id;
    for (let i = 0; i < 28; i++) {
      await adminSql(
        `INSERT INTO audit_logs (id, school_id, action, target_type, target_id, created_at)
         VALUES ($1::uuid, $2::uuid, $3, 'pagination_test', $4, now() - ($5 || ' minutes')::interval)`,
        [uuidv7(), schoolId, i % 2 === 0 ? "test.even" : "test.odd", `record-${i}`, i],
      );
    }
    const first = await owner.get("/audit-logs?page=1&limit=10&action=test.even");
    expect(first.status).toBe(200);
    expect(first.body.limit).toBe(10);
    expect(first.body.pages).toBeGreaterThanOrEqual(1);
    expect(first.body.total).toBeGreaterThanOrEqual(14);
    expect(first.body.data.length).toBeLessThanOrEqual(10);
    expect(first.body.data.every((row: { action: string }) => row.action.startsWith("test.even"))).toBe(true);

    const second = await owner.get("/audit-logs?page=2&limit=10&action=test.even");
    expect(second.status).toBe(200);
    expect(second.body.page).toBe(2);
  });
});
