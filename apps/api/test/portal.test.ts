// Parent and student pages (13.6): T24, T25, T26, T27.
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn, studentByName } from "./helpers.js";

describe("parent page", () => {
  it("a parent sees only linked children (T24)", async () => {
    const s = await signIn(PHONES.parent);
    const res = await s.get("/portal/students");
    expect(res.status).toBe(200);
    expect(res.body.data.map((c: { firstName: string }) => c.firstName).sort()).toEqual(["Aaron", "Little"]);
    const other = await studentByName("Blessing", "Jones");
    expect((await s.get(`/portal/students/${other.id}/attendance`)).status).toBe(404);
    expect((await s.get(`/portal/students/${other.id}/results`)).status).toBe(404);
  });
  it("only released grades are shown (T25)", async () => {
    const s = await signIn(PHONES.parent);
    const aaron = await studentByName("Aaron", "Toe");
    const res = await s.get(`/portal/students/${aaron.id}/results`);
    expect(res.status).toBe(200);
    expect(res.body.data.every((r: { subject: string }) => r.subject === "Mathematics")).toBe(true);
    expect(res.body.data.length).toBeGreaterThan(0);
  });
  it("hiding a child from a parent takes effect on the next request (PRT-06, T27)", async () => {
    const s = await signIn(PHONES.parent);
    const little = await studentByName("Little", "Toe");
    await adminSql(
      "UPDATE student_guardians SET portal_access = false, portal_access_reason = 'Court order (test)' WHERE student_id = $1",
      [little.id],
    );
    const res = await s.get("/portal/students");
    expect(res.body.data.map((c: { firstName: string }) => c.firstName)).toEqual(["Aaron"]);
    expect((await s.get(`/portal/students/${little.id}/attendance`)).status).toBe(404);
    await adminSql("UPDATE student_guardians SET portal_access = true WHERE student_id = $1", [little.id]);
  });
  it("parents can see bills; LRD and USD stay apart", async () => {
    const s = await signIn(PHONES.parent);
    const aaron = await studentByName("Aaron", "Toe");
    const res = await s.get(`/portal/students/${aaron.id}/statement`);
    expect(res.status).toBe(200);
    expect(Object.keys(res.body.owed).sort()).toEqual(["LRD", "USD"]);
  });
});

describe("student page (T26)", () => {
  it("a student sees only themself and no fees unless the school allows it", async () => {
    const peter = await studentByName("Peter", "Doe");
    const s = await signIn(peter.admission_number);
    const list = await s.get("/portal/students");
    expect(list.body.data.map((x: { id: string }) => x.id)).toEqual([peter.id]);
    const other = await studentByName("Comfort", "Massaquoi");
    expect((await s.get(`/portal/students/${other.id}/attendance`)).status).toBe(404);
    expect((await s.get(`/portal/students/${peter.id}/statement`)).status).toBe(403);
  });
});
