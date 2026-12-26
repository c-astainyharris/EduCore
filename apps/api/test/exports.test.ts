// EXP-01/02: POST /exports queues export.run; the worker builds a ZIP of every school
// table as CSVs; GET /exports/:id/download hands out a single-use 24-hour link.
import { beforeAll, describe, expect, it } from "vitest";
import type request from "supertest";
import { withTenant } from "@educore/db";
import {
  PHONES,
  adminSql,
  jobs,
  schoolId,
  signIn,
  testServices,
  type Session,
} from "./helpers.js";
import { buildDataExport, exportTables } from "../../worker/src/processors/export.js";

let sid = "";
let owner: Session;

beforeAll(async () => {
  sid = await schoolId("SHA");
  owner = await signIn(PHONES.owner);
});

describe("full data export", () => {
  it("queues the worker job, lists the request and refuses early downloads", async () => {
    const res = await owner.post("/exports");
    expect(res.status).toBe(200);
    const id = res.body.data.id as string;
    expect(res.body.data.status).toBe("queued");
    expect(jobs.sent.at(-1)).toMatchObject({
      name: "export.run",
      data: { schoolId: sid, exportId: id },
    });
    // A second click inside 15 minutes reuses the fresh request instead of doubling work.
    const again = await owner.post("/exports");
    expect(again.body.data).toMatchObject({ id, reused: true });

    const list = await owner.get("/exports");
    expect(list.status).toBe(200);
    expect(list.body.data.map((e: { id: string }) => e.id)).toContain(id);
    const one = await owner.get(`/exports/${id}`);
    expect(one.body.data.status).toBe("queued");
    const early = await owner.get(`/exports/${id}/download`);
    expect(early.status).toBe(409);
  });

  it("is refused to staff without data.export", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    expect((await teacher.post("/exports")).status).toBe(403);
    expect((await teacher.get("/exports")).status).toBe(403);
  });

  it("the worker writes every table as CSV, without credentials or other schools", async () => {
    const tables = await withTenant(
      testServices().db,
      { userId: null, schoolId: sid },
      (tx) => exportTables(tx, sid),
    );
    expect(tables.has("students")).toBe(true);
    expect(tables.has("users")).toBe(true);
    expect(tables.has("schools")).toBe(true);
    // Credential material is never exported.
    expect(tables.has("account-codes")).toBe(false);
    expect(tables.has("sessions")).toBe(false);
    expect(tables.has("mfa-recovery-codes")).toBe(false);

    const students = tables.get("students")!.toString("utf8");
    expect(students).toContain("Emmanuel");
    const users = tables.get("users")!.toString("utf8");
    const header = users.slice(0, users.indexOf("\n"));
    expect(header).not.toContain("password_hash");
    expect(header).not.toContain("mfa_secret_enc");
    // users is a global table: only this school's members may appear.
    const memberRows = await adminSql<{ user_id: string }>(
      "SELECT user_id FROM school_memberships WHERE school_id = $1",
      [sid],
    );
    const ids = new Set(memberRows.map((m) => m.user_id));
    const exportedIds = users
      .split("\r\n")
      .slice(1)
      .filter(Boolean)
      .map((l) => l.split(",")[0]!);
    expect(exportedIds.length).toBeGreaterThan(0);
    for (const id of exportedIds) expect(ids.has(id)).toBe(true);
    // schools has no RLS either: exactly this school's row, not every school.
    const schools = tables.get("schools")!.toString("utf8").trim().split("\r\n");
    expect(schools.length).toBe(2); // header + one row
  });

  it("builds the ZIP, marks the export ready and serves it once", async () => {
    const services = testServices();
    const created = await owner.post("/exports");
    const id = created.body.data.id as string;

    const outcome = await buildDataExport(services.db, services.files, {
      schoolId: sid,
      exportId: id,
    });
    expect(outcome).toBe("stored");
    // A retried job does not rebuild or duplicate the file.
    expect(
      await buildDataExport(services.db, services.files, { schoolId: sid, exportId: id }),
    ).toBe("already_ready");

    const status = await owner.get(`/exports/${id}`);
    expect(status.body.data.status).toBe("ready");
    expect(status.body.data.expiresAt).toBeTruthy();

    const link = await owner.get(`/exports/${id}/download`);
    expect(link.status).toBe(200);
    expect(link.body.ready).toBe(true);
    expect(link.body.filename).toMatch(/\.zip$/);
    const path = new URL(link.body.url, "http://test").pathname;
    const file = (await owner.agent
      .get(path)
      .buffer(true)
      .parse((res, cb) => {
        const chunks: Buffer[] = [];
        res.on("data", (c: Buffer) => chunks.push(c));
        res.on("end", () => cb(null, Buffer.concat(chunks)));
      })) as request.Response & { body: Buffer };
    expect(file.status).toBe(200);
    expect(file.headers["content-type"]).toBe("application/zip");
    expect(file.body.subarray(0, 2).toString("latin1")).toBe("PK");
    // Filenames sit in the ZIP's headers uncompressed.
    const names = file.body.toString("latin1");
    for (const n of ["README.txt", "students.csv", "users.csv", "invoices.csv"])
      expect(names).toContain(n);

    // Single use: the same export cannot be downloaded twice.
    const second = await owner.get(`/exports/${id}/download`);
    expect(second.status).toBe(409);
  });
});
