// T2: every school table has RLS enabled and forced; the app role cannot bypass it.
import { describe, expect, it } from "vitest";
import { adminSql } from "./helpers.js";

const GLOBAL_WITH_SCHOOL_ID = new Set([
  "support_grants",
  "school_domains", // D72: looked up before any school is known; public addresses only
  "platform_audit_logs",
  "roles",
  "role_permissions",
  "idempotency_keys",
  "document_counters",
]);

describe("row-level security catalog (T2)", () => {
  it("every table with school_id has RLS enabled and forced", async () => {
    const rows = await adminSql<{ relname: string; relrowsecurity: boolean; relforcerowsecurity: boolean }>(`
      SELECT c.relname, c.relrowsecurity, c.relforcerowsecurity FROM pg_class c
      WHERE c.relkind = 'r' AND c.relnamespace = 'public'::regnamespace
        AND EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'school_id' AND NOT a.attisdropped)`);
    expect(rows.length).toBeGreaterThan(55);
    const missing = rows.filter(
      (r) =>
        !(r.relrowsecurity && r.relforcerowsecurity) &&
        !["support_grants", "platform_audit_logs", "school_domains"].includes(r.relname),
    );
    expect(missing.map((r) => r.relname)).toEqual([]);
    for (const t of ["idempotency_keys", "document_counters", "roles", "role_permissions"]) {
      expect(rows.find((r) => r.relname === t)?.relforcerowsecurity, t).toBe(true);
    }
    void GLOBAL_WITH_SCHOOL_ID;
  });
  it("educore_app is not superuser, cannot bypass RLS and owns no tables", async () => {
    const [role] = await adminSql<{ rolsuper: boolean; rolbypassrls: boolean }>(
      "SELECT rolsuper, rolbypassrls FROM pg_roles WHERE rolname = 'educore_app'",
    );
    expect(role).toEqual({ rolsuper: false, rolbypassrls: false });
    const owned = await adminSql(
      "SELECT relname FROM pg_class WHERE relowner = 'educore_app'::regrole AND relnamespace = 'public'::regnamespace",
    );
    expect(owned).toEqual([]);
  });
  it("audit log is append-only for the app role (AUD-03)", async () => {
    const [p] = await adminSql<{ upd: boolean; del: boolean }>(
      "SELECT has_table_privilege('educore_app','audit_logs','UPDATE') AS upd, has_table_privilege('educore_app','audit_logs','DELETE') AS del",
    );
    expect(p).toEqual({ upd: false, del: false });
  });
});
