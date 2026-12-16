// Attendance reports (13.3, ATT-09; D63). Today in tests is Monday 14 December 2026, 08:00.
// Grade 4A gets three students and rolls on 7–11 and 14 December (none on 1–4 December):
//   Ann   P A A A P P   → absent 3 of the last 10 school days (ATT-09)
//   Ben   P P P P P L
//   =Cal  joins on 9 December: · · P P P P  (his first name tests the CSV formula guard)
import { beforeAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

let schoolId = "";
let sectionId = "";
const ids: Record<string, string> = {};
const DAYS = ["2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14"];
const MARKS: Record<string, (string | null)[]> = {
  Ann: ["present", "absent", "absent", "absent", "present", "present"],
  Ben: ["present", "present", "present", "present", "present", "late"],
  "=Cal": [null, null, "present", "present", "present", "present"],
};

beforeAll(async () => {
  const [school] = await adminSql<{ id: string }>(`SELECT id FROM schools WHERE code = 'SHA'`);
  schoolId = school!.id;
  const [sec] = await adminSql<{ id: string }>(
    `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id WHERE c.school_id = $1 AND c.name = 'Grade 4' AND s.name = 'A'`,
    [schoolId],
  );
  sectionId = sec!.id;
  const [year] = await adminSql<{ id: string }>(
    `SELECT id FROM academic_years WHERE school_id = $1 AND status = 'current'`,
    [schoolId],
  );
  for (const [i, first] of Object.keys(MARKS).entries()) {
    const [st] = await adminSql<{ id: string }>(
      `INSERT INTO students (id, school_id, admission_number, first_name, last_name, date_of_birth, sex)
       VALUES (gen_random_uuid(), $1, $2, $3, 'Roll', '2017-03-03', 'female') RETURNING id`,
      [schoolId, `SHA-AT-${i}`, first],
    );
    ids[first] = st!.id;
    await adminSql(
      `INSERT INTO enrollments (id, school_id, student_id, year_id, section_id, starts_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)`,
      [schoolId, st!.id, year!.id, sectionId, first === "=Cal" ? "2026-12-09" : "2026-09-07"],
    );
  }
  for (const [k, date] of DAYS.entries()) {
    const [sess] = await adminSql<{ id: string }>(
      `INSERT INTO attendance_sessions (id, school_id, section_id, date, version, submitted_by, captured_at, first_applied_at)
       SELECT gen_random_uuid(), $1, $2, $3::date, 1, u.id, $4::timestamptz, $4::timestamptz FROM users u WHERE u.phone = $5 RETURNING id`,
      [schoolId, sectionId, date, `${date}T08:30:00Z`, PHONES.principal],
    );
    for (const [first, marks] of Object.entries(MARKS))
      if (marks[k])
        await adminSql(
          `INSERT INTO attendance_records (id, school_id, session_id, student_id, status) VALUES (gen_random_uuid(), $1, $2, $3, $4::attendance_status)`,
          [schoolId, sess!.id, ids[first], marks[k]],
        );
  }
});

describe("daily report (13.3, ATT-09)", () => {
  it("shows each class with its roll and present rate, and students absent 3 of the last 10 school days", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.get("/attendance/reports/daily?date=2026-12-14");
    expect(res.status).toBe(200);
    expect(res.body.schoolDay).toBe(true);
    const g4 = res.body.rows.find((r: { sectionId: string }) => r.sectionId === sectionId);
    expect(g4).toMatchObject({
      label: "Grade 4",
      enrolled: 3,
      rollTaken: true,
      present: 2,
      late: 1,
      absent: 0,
      rate: "100.0",
    });
    expect(res.body.repeated).toEqual([
      expect.objectContaining({ studentId: ids.Ann, classLabel: "Grade 4", days: 3 }),
    ]);
    // Before 10:00 today, no class is listed as missing its roll yet.
    expect(res.body.noRoll).toEqual([]);
  });

  it("for a past day, classes with students but no roll are listed", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.get("/attendance/reports/daily?date=2026-12-04");
    expect(res.body.noRoll).toContain("Grade 4");
    expect((await p.get("/attendance/reports/daily?date=2026-12-30")).status).toBe(400); // after today
    const holiday = await p.get("/attendance/reports/daily?date=2026-12-12"); // a Saturday
    expect(holiday.body.schoolDay).toBe(false);
    expect(holiday.body.noRoll).toEqual([]);
  });

  it("a teacher sees only their own classes", async () => {
    const t = await signIn(PHONES.teacherMath);
    const res = await t.get("/attendance/reports/daily?date=2026-12-14");
    expect(res.status).toBe(200);
    expect(res.body.rows.some((r: { sectionId: string }) => r.sectionId === sectionId)).toBe(false);
    expect(res.body.repeated).toEqual([]);
  });
});

describe("monthly register (13.3)", () => {
  it("marks every school day per student, with blanks for no roll and dots before a student joined", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.get(`/attendance/reports/monthly?sectionId=${sectionId}&month=2026-12`);
    expect(res.status).toBe(200);
    expect(res.body.days).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", ...DAYS]);
    expect(res.body.missing).toEqual(["2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04"]);
    const ann = res.body.rows.find((r: { studentId: string }) => r.studentId === ids.Ann);
    expect(ann.marks).toEqual(["", "", "", "", "P", "A", "A", "A", "P", "P"]);
    expect(ann).toMatchObject({ present: 3, absent: 3, rate: "50.0" });
    const cal = res.body.rows.find((r: { studentId: string }) => r.studentId === ids["=Cal"]);
    expect(cal.marks.slice(0, 6)).toEqual(["·", "·", "·", "·", "·", "·"]);
    expect(cal.marks.slice(6)).toEqual(["P", "P", "P", "P"]);
  });

  it("a teacher cannot open another class's register", async () => {
    const t = await signIn(PHONES.teacherMath);
    expect((await t.get(`/attendance/reports/monthly?sectionId=${sectionId}&month=2026-12`)).status).toBe(
      404,
    );
  });

  it("downloads as CSV and Excel; formula-like names are made safe; every download is logged", async () => {
    const p = await signIn(PHONES.principal);
    const csv = await p
      .get(`/attendance/reports/monthly?sectionId=${sectionId}&month=2026-12&format=csv`)
      .buffer(true);
    expect(csv.status).toBe(200);
    expect(csv.headers["content-type"]).toContain("text/csv");
    const text = csv.text.replace(/^\uFEFF/, "");
    expect(text.split("\r\n")[0]).toBe("Student,01,02,03,04,07,08,09,10,11,14,P,L,A,E,Present %");
    expect(text).toContain("'=Cal Roll");
    const xlsx = await p.get(`/attendance/reports/monthly?sectionId=${sectionId}&month=2026-12&format=xlsx`);
    expect(xlsx.headers["content-type"]).toContain("spreadsheetml");
    const [log] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM data_export_logs WHERE what = 'attendance.monthly'`,
    );
    expect(Number(log!.n)).toBeGreaterThanOrEqual(2);
  });
});

describe("student history (13.3)", () => {
  it("lists the student's days with totals and the school days with no roll", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.get(`/attendance/reports/student?studentId=${ids.Ann}&from=2026-12-01`);
    expect(res.status).toBe(200);
    expect(res.body.totals).toEqual({ present: 3, absent: 3, late: 0, excused: 0 });
    expect(res.body.noRoll).toBe(4);
    expect(res.body.records[0]).toMatchObject({
      date: "2026-12-14",
      status: "present",
      classLabel: "Grade 4",
    });
    const t = await signIn(PHONES.teacherMath);
    expect((await t.get(`/attendance/reports/student?studentId=${ids.Ann}`)).status).toBe(404);
  });
});
