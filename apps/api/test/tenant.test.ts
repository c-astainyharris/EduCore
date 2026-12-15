// T1 / T22: one school can never read or change another school's records.
import { describe, expect, it } from "vitest";
import { PHONES, signIn, studentByName } from "./helpers.js";

describe("tenant isolation (T1, T22)", () => {
  it("School SHA staff cannot read a School RMS student by ID", async () => {
    const s = await signIn(PHONES.principal);
    const rms = await studentByName("Zoe", "Gaye");
    const res = await s.get(`/students/${rms.id}`);
    expect(res.status).toBe(404);
    expect(JSON.stringify(res.body)).not.toContain("Gaye");
  });
  it("search never returns another school's students", async () => {
    const s = await signIn(PHONES.principal);
    const res = await s.get("/students?q=Gaye");
    expect(res.status).toBe(200);
    expect(res.body.data).toEqual([]);
  });
  it("cannot record a payment for another school's student", async () => {
    const s = await signIn(PHONES.finance);
    const rms = await studentByName("Moses", "Barclay");
    const res = await s.post(
      "/payments",
      { studentId: rms.id, amountMinor: 1000, currency: "USD", method: "cash", receivedOn: "2026-12-14" },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(res.status).toBe(404);
  });
  it("RMS owner sees only RMS students", async () => {
    const s = await signIn(PHONES.rmsOwner);
    const res = await s.get("/students");
    expect(res.status).toBe(200);
    expect(res.body.data.map((x: { admissionNumber: string }) => x.admissionNumber.slice(0, 3))).toEqual([
      "RMS",
      "RMS",
      "RMS",
    ]);
  });
});
