// Changing an earlier day's roll (ATT-05): a reason is needed and kept in the activity log with
// before and after; rolls older than 7 days need attendance.amend.old. Today in tests is 14 December 2026.
// The seed has a roll for Grade 7A on every school day; 7 December's is removed here first.
import { beforeAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

let sectionId = "";
let roster: string[] = [];

beforeAll(async () => {
  const [r] = await adminSql<{ id: string }>(
    `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id JOIN schools sc ON sc.id = s.school_id WHERE sc.code = 'SHA' AND c.name = 'Grade 7' AND s.name = 'A'`,
  );
  sectionId = r!.id;
  await adminSql(
    `DELETE FROM attendance_records WHERE session_id IN (SELECT id FROM attendance_sessions WHERE section_id = $1 AND date = '2026-12-07')`,
    [sectionId],
  );
  await adminSql(`DELETE FROM attendance_sessions WHERE section_id = $1 AND date = '2026-12-07'`, [
    sectionId,
  ]);
});

const roll = (date: string, baseVersion: number, absentIndex: number, extra: object = {}) => ({
  sectionId,
  date,
  baseVersion,
  capturedAt: `${date}T08:00:00Z`,
  records: roster.map((id, i) => ({
    studentId: id,
    status: i === absentIndex ? "absent" : "present",
    reason: null,
  })),
  ...extra,
});
const key = () => ({ "Idempotency-Key": crypto.randomUUID() });
const session = async (date: string) =>
  (
    await adminSql<{ id: string; version: number }>(
      `SELECT id, version FROM attendance_sessions WHERE section_id = $1 AND date = $2::date`,
      [sectionId, date],
    )
  )[0]!;

describe("changing an earlier roll (ATT-05)", () => {
  it("the first roll for an earlier day needs no reason; changing it does, and the log keeps before, after and why", async () => {
    const t = await signIn(PHONES.teacherMath);
    roster = (await t.get(`/attendance/roster?sectionId=${sectionId}&date=2026-12-07`)).body.students.map(
      (s: { id: string }) => s.id,
    );
    const first = await t.post("/attendance/rolls", roll("2026-12-07", 0, 0), key());
    expect(first.status).toBe(200);

    const noReason = await t.post("/attendance/rolls", roll("2026-12-07", 1, 1), key());
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.fields.changeReason).toBeTruthy();

    const sameAgain = await t.post("/attendance/rolls", roll("2026-12-07", 1, 0), key());
    expect(sameAgain.status).toBe(200); // nothing changed, so no reason needed

    const withReason = await t.post(
      "/attendance/rolls",
      roll("2026-12-07", 2, 1, { changeReason: "Mother brought a note the next day" }),
      key(),
    );
    expect(withReason.status).toBe(200);
    const [log] = await adminSql<{
      reason: string;
      diff: { changed: { studentId: string; from: string; to: string }[] };
    }>(
      `SELECT reason, diff FROM audit_logs WHERE action = 'attendance.change' AND target_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [first.body.sessionId],
    );
    expect(log!.reason).toBe("Mother brought a note the next day");
    expect(log!.diff.changed).toEqual(
      expect.arrayContaining([
        { studentId: roster[0], from: "absent", to: "present" },
        { studentId: roster[1], from: "present", to: "absent" },
      ]),
    );
  });

  it("the change route always needs a reason and the current version", async () => {
    const t = await signIn(PHONES.teacherMath);
    const s = await session("2026-12-08");
    const records = roster.map((id) => ({ studentId: id, status: "present", reason: null }));
    expect((await t.patch(`/attendance/rolls/${s.id}`, { version: s.version, records })).status).toBe(400);
    const why = "Everyone was in class after all";
    expect(
      (await t.patch(`/attendance/rolls/${s.id}`, { version: s.version + 5, records, reason: why })).status,
    ).toBe(409);
    const ok = await t.patch(`/attendance/rolls/${s.id}`, { version: s.version, records, reason: why });
    expect(ok.status).toBe(200);
    expect(ok.body.version).toBe(s.version + 1);
  });

  it("a roll older than 7 days: the teacher cannot change it, the principal can with a reason", async () => {
    // An old roll, made here if the seed has none for that day.
    const [principal] = await adminSql<{ id: string }>(`SELECT id FROM users WHERE phone = $1`, [
      PHONES.principal,
    ]);
    await adminSql(
      `INSERT INTO attendance_sessions (id, school_id, section_id, date, version, submitted_by)
       SELECT gen_random_uuid(), school_id, id, '2026-12-01', 1, $2 FROM sections WHERE id = $1
       ON CONFLICT DO NOTHING`,
      [sectionId, principal!.id],
    );
    const s = await session("2026-12-01");
    for (const id of roster)
      await adminSql(
        `INSERT INTO attendance_records (id, school_id, session_id, student_id, status)
         SELECT gen_random_uuid(), school_id, $1, $2, 'present' FROM attendance_sessions WHERE id = $1
         ON CONFLICT DO NOTHING`,
        [s.id, id],
      );
    const records = roster.map((id, i) => ({
      studentId: id,
      status: i === 2 ? "absent" : "present",
      reason: null,
    }));
    const body = { version: s.version, records, reason: "Register book shows this student absent" };
    const t = await signIn(PHONES.teacherMath);
    expect((await t.patch(`/attendance/rolls/${s.id}`, body)).status).toBe(422);
    const p = await signIn(PHONES.principal);
    const ok = await p.patch(`/attendance/rolls/${s.id}`, body);
    expect(ok.status).toBe(200);
    // A change days later never sends an absence text (D33).
    const [sms] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM sms_messages WHERE kind = 'absence' AND dedupe_key LIKE '%:2026-12-01:%'`,
    );
    expect(sms!.n).toBe("0");
  });
});
