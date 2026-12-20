// T4, T5, T13 and the 10.2 sync protocol.
import { describe, expect, it } from "vitest";
import { adminSql, jobs, PHONES, signIn } from "./helpers.js";

async function section7A() {
  const [r] = await adminSql<{ id: string }>(
    `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id JOIN schools sc ON sc.id = s.school_id WHERE sc.code = 'SHA' AND c.name = 'Grade 7' AND s.name = 'A'`,
  );
  return r!.id;
}

describe("attendance sync (10.2)", () => {
  it("same operation sent twice = one roll and one SMS per parent (T4)", async () => {
    const s = await signIn(PHONES.teacherMath);
    const sectionId = await section7A();
    const roster = await s.get(`/attendance/roster?sectionId=${sectionId}&date=2026-12-14`);
    expect(roster.status).toBe(200);
    const records = roster.body.students.map((st: { id: string }, i: number) => ({
      studentId: st.id,
      status: i === 0 ? "absent" : "present",
      reason: null,
    }));
    const body = {
      sectionId,
      date: "2026-12-14",
      baseVersion: 0,
      capturedAt: "2026-12-14T08:01:00Z",
      records,
    };
    const key = crypto.randomUUID();
    const before = jobs.sent.length;
    const a = await s.post("/attendance/rolls", body, { "Idempotency-Key": key });
    const b = await s.post("/attendance/rolls", body, { "Idempotency-Key": key });
    expect(a.status).toBe(200);
    expect(a.body.result).toBe("applied");
    expect(b.body.result).toBe("duplicate");
    expect(b.body.sessionId).toBe(a.body.sessionId);
    const sms = await adminSql(
      "SELECT * FROM sms_messages WHERE kind = 'absence' AND dedupe_key LIKE '%:2026-12-14:%'",
    );
    expect(sms.length).toBe(1);
    expect(jobs.sent.length - before).toBe(1);
  });
  it("the same key with a different body is refused", async () => {
    const s = await signIn(PHONES.teacherMath);
    const sectionId = await section7A();
    const key = crypto.randomUUID();
    const r = (await s.get(`/attendance/roster?sectionId=${sectionId}&date=2026-12-14`)).body;
    const records = r.students.map((st: { id: string }) => ({
      studentId: st.id,
      status: "present",
      reason: null,
    }));
    await s.post(
      "/attendance/rolls",
      { sectionId, date: "2026-12-14", baseVersion: r.version, capturedAt: "2026-12-14T08:05:00Z", records },
      { "Idempotency-Key": key },
    );
    const res = await s.post(
      "/attendance/rolls",
      { sectionId, date: "2026-12-14", baseVersion: r.version, capturedAt: "2026-12-14T08:06:00Z", records },
      { "Idempotency-Key": key },
    );
    expect(res.status).toBe(422);
  });
  it("changing absent to present before sending cancels the SMS (ATT-08)", async () => {
    const sms = await adminSql<{ status: string }>(
      "SELECT status::text FROM sms_messages WHERE kind = 'absence' AND dedupe_key LIKE '%:2026-12-14:%'",
    );
    expect(sms[0]!.status).toBe("cancelled");
  });
  it("two devices from the same base version: the second gets 409 with server records (T5)", async () => {
    const s = await signIn(PHONES.teacherMath);
    const sectionId = await section7A();
    const roster = await s.get(`/attendance/roster?sectionId=${sectionId}&date=2026-12-14`);
    const records = roster.body.students.map((st: { id: string }) => ({
      studentId: st.id,
      status: "late",
      reason: null,
    }));
    const stale = {
      sectionId,
      date: "2026-12-14",
      baseVersion: 0,
      capturedAt: "2026-12-14T09:00:00Z",
      records,
    };
    const res = await s.post("/attendance/rolls", stale, { "Idempotency-Key": crypto.randomUUID() });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("VERSION_CONFLICT");
    expect(res.body.error.details.server.version).toBeGreaterThan(0);
  });
  it("a roll synced on a later day sends no SMS (T13)", async () => {
    const s = await signIn(PHONES.teacherMath);
    const sectionId = await section7A();
    // 9 December already has a roll from that morning; marking absences now (14 December) is late.
    const roster = await s.get(`/attendance/roster?sectionId=${sectionId}&date=2026-12-09`);
    const records = roster.body.students.map((st: { id: string }, i: number) => ({
      studentId: st.id,
      status: i < 2 ? "absent" : "present",
      reason: null,
    }));
    const res = await s.post(
      "/attendance/rolls",
      {
        sectionId,
        date: "2026-12-09",
        baseVersion: roster.body.version,
        capturedAt: "2026-12-14T08:00:00Z",
        changeReason: "Absence notes handed in late", // ATT-05
        records,
      },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(res.status).toBe(200);
    expect(await adminSql("SELECT 1 FROM sms_messages WHERE dedupe_key LIKE '%:2026-12-09:%'")).toEqual([]);
  });
  it("weekends, days off and future dates are refused (ATT-06)", async () => {
    const s = await signIn(PHONES.teacherMath);
    const sectionId = await section7A();
    for (const date of ["2026-12-12", "2026-11-05", "2026-12-15"]) {
      const res = await s.post(
        "/attendance/rolls",
        {
          sectionId,
          date,
          baseVersion: 0,
          capturedAt: "2026-12-14T08:00:00Z",
          records: [{ studentId: crypto.randomUUID(), status: "present", reason: null }],
        },
        { "Idempotency-Key": crypto.randomUUID() },
      );
      expect(res.body.error?.code, date).toBe("DATE_NOT_SCHOOL_DAY");
    }
  });
  it("a teacher cannot take attendance for a section that is not theirs", async () => {
    const s = await signIn(PHONES.teacherMath);
    const [g10] = await adminSql<{ id: string }>(
      `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id WHERE c.name = 'Grade 10'`,
    );
    expect((await s.get(`/attendance/roster?sectionId=${g10!.id}&date=2026-12-14`)).status).toBe(404);
  });
});
