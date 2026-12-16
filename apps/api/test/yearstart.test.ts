// New school year and year start (SCH-02, STU-14, 9.4; D64). Runs in the second school (RMS) so
// the main school's year stays as it is; everything changed here is put back at the end.
// RMS has Grade 8 with three students. The test adds Grade 9 (Grade 8's next class), 203 students
// who will not return (to make batches of 200), and one student with no decision.
//   first RMS student  → promote  → Grade 9
//   second             → repeat   → Grade 8 again
//   third              → summer school not finished → skipped
//   Eve                → no decision → skipped
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

let rms = "";
let fromYear = "";
let toYear = "";
let g8 = "";
let g9 = "";
let g9Section = "";
const kids: string[] = [];
let eve = "";
const extras: string[] = [];

const year2027 = {
  name: "2027/2028",
  startsOn: "2027-09-06",
  endsOn: "2028-07-14",
  semesters: [
    {
      name: "1st Semester",
      startsOn: "2027-09-06",
      endsOn: "2028-01-28",
      examStartsOn: "2028-01-17",
      examEndsOn: "2028-01-28",
      periods: [
        { name: "Period 1", startsOn: "2027-09-06", endsOn: "2027-10-15" },
        { name: "Period 2", startsOn: "2027-10-18", endsOn: "2027-11-26" },
        { name: "Period 3", startsOn: "2027-11-29", endsOn: "2028-01-14" },
      ],
    },
    {
      name: "2nd Semester",
      startsOn: "2028-01-31",
      endsOn: "2028-07-14",
      periods: [
        { name: "Period 4", startsOn: "2028-01-31", endsOn: "2028-03-10" },
        { name: "Period 5", startsOn: "2028-03-13", endsOn: "2028-04-21" },
        { name: "Period 6", startsOn: "2028-04-24", endsOn: "2028-06-16" },
      ],
    },
  ],
  daysOff: [{ date: "2027-12-25", label: "Christmas Day" }],
};

beforeAll(async () => {
  const [s] = await adminSql<{ id: string }>(`SELECT id FROM schools WHERE code = 'RMS'`);
  rms = s!.id;
  const [y] = await adminSql<{ id: string }>(
    `SELECT id FROM academic_years WHERE school_id = $1 AND status = 'current'`,
    [rms],
  );
  fromYear = y!.id;
  const [c] = await adminSql<{ id: string; level_id: string }>(
    `SELECT id, level_id FROM classes WHERE school_id = $1 AND name = 'Grade 8'`,
    [rms],
  );
  g8 = c!.id;
  const [n] = await adminSql<{ id: string }>(
    `INSERT INTO classes (id, school_id, level_id, name, sequence) VALUES (gen_random_uuid(), $1, $2, 'Grade 9', 99) RETURNING id`,
    [rms, c!.level_id],
  );
  g9 = n!.id;
  const [sec] = await adminSql<{ id: string }>(
    `INSERT INTO sections (id, school_id, class_id, name) VALUES (gen_random_uuid(), $1, $2, 'A') RETURNING id`,
    [rms, g9],
  );
  g9Section = sec!.id;
  const [g8sec] = await adminSql<{ id: string }>(`SELECT id FROM sections WHERE class_id = $1 LIMIT 1`, [g8]);
  kids.push(
    ...(
      await adminSql<{ student_id: string }>(
        `SELECT student_id FROM enrollments WHERE section_id = $1 AND status = 'active' ORDER BY student_id`,
        [g8sec!.id],
      )
    ).map((r) => r.student_id),
  );
  const [principal] = await adminSql<{ id: string }>(`SELECT id FROM users WHERE phone = $1`, [
    PHONES.rmsOwner,
  ]);
  const decide = (studentId: string, decision: string) =>
    adminSql(
      `INSERT INTO promotion_decisions (id, school_id, student_id, year_id, suggestion, decision, condition_subjects, decided_by)
       VALUES (gen_random_uuid(), $1, $2, $3, $4::promotion_decision, $4::promotion_decision, '{}', $5)`,
      [rms, studentId, fromYear, decision, principal!.id],
    );
  await decide(kids[0]!, "promote");
  await decide(kids[1]!, "repeat");
  await decide(kids[2]!, "conditional");
  const add = async (first: string, no: string) => {
    const [st] = await adminSql<{ id: string }>(
      `INSERT INTO students (id, school_id, admission_number, first_name, last_name, date_of_birth, sex)
       VALUES (gen_random_uuid(), $1, $2, $3, 'Start', '2012-01-01', 'male') RETURNING id`,
      [rms, no, first],
    );
    await adminSql(
      `INSERT INTO enrollments (id, school_id, student_id, year_id, section_id, starts_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, '2026-09-07')`,
      [rms, st!.id, fromYear, g8sec!.id],
    );
    return st!.id;
  };
  eve = await add("Eve", "RMS-YS-EVE");
  for (let i = 0; i < 203; i++) {
    const id = await add(`Extra${i}`, `RMS-YS-${String(i).padStart(3, "0")}`);
    extras.push(id);
    await decide(id, "not_to_return");
  }
});

afterAll(async () => {
  // Put RMS back as other test files expect it: three active students, the 2026/2027 year current.
  await adminSql(`UPDATE students SET status = 'withdrawn' WHERE id = ANY($1::uuid[])`, [[eve, ...extras]]);
  if (toYear) {
    await adminSql(`UPDATE academic_years SET status = 'planned' WHERE id = $1`, [toYear]);
    await adminSql(`UPDATE academic_years SET status = 'current' WHERE id = $1`, [fromYear]);
  }
});

describe("a new school year (SCH-02)", () => {
  it("refuses periods outside their semester and years that overlap", async () => {
    const p = await signIn(PHONES.rmsOwner);
    const bad = structuredClone(year2027);
    bad.semesters[0]!.periods[2]!.endsOn = "2028-02-10";
    const r1 = await p.post("/academic-years", bad);
    expect(r1.status).toBe(400);
    expect(Object.values(r1.body.error.fields)[0]).toContain("Period 3");
    const overlap = await p.post("/academic-years", {
      ...year2027,
      name: "2026/2027",
      startsOn: "2026-10-01",
      endsOn: "2027-06-30",
      semesters: [],
    });
    expect(overlap.status).toBe(400); // no semesters
    const clash = await p.post("/academic-years", {
      ...year2027,
      name: "2027/2028",
      startsOn: "2027-07-01",
      semesters: [{ ...year2027.semesters[0]!, startsOn: "2027-09-06" }],
    });
    expect(clash.status).toBe(409);
    expect(clash.body.error.code).toBe("DATE_OVERLAP");
  });

  it("adds the year as planned, with its semesters, periods and days off", async () => {
    const p = await signIn(PHONES.rmsOwner);
    const res = await p.post("/academic-years", year2027);
    expect(res.status).toBe(201);
    toYear = res.body.id;
    const years = (await p.get("/academic-years")).body.data as {
      id: string;
      status: string;
      semesters: { periods: unknown[] }[];
    }[];
    const y = years.find((x) => x.id === toYear)!;
    expect(y.status).toBe("planned");
    expect(y.semesters.map((s) => s.periods.length)).toEqual([3, 3]);
  });
});

describe("year start (STU-14, D64)", () => {
  it("the preview shows where each class goes and that Grade 8 needs a next class", async () => {
    const p = await signIn(PHONES.rmsOwner);
    const res = await p.get(`/year-starts/preview?toYearId=${toYear}`);
    expect(res.status).toBe(200);
    const row = res.body.rows.find((r: { classId: string }) => r.classId === g8);
    expect(row).toMatchObject({
      students: 207,
      promote: 1,
      repeat: 1,
      conditional: 1,
      undecided: 1,
      not_to_return: 203,
      problem: "no_next_class",
    });
    expect((await p.patch(`/classes/${g8}`, { nextClassId: g9 })).status).toBe(200);
    const again = (await p.get(`/year-starts/preview?toYearId=${toYear}`)).body.rows.find(
      (r: { classId: string }) => r.classId === g8,
    );
    expect(again).toMatchObject({ problem: null, nextClass: { name: "Grade 9" } });
  });

  it("moves students in batches of 200; starting again continues the same run, never twice", async () => {
    const p = await signIn(PHONES.rmsOwner);
    const first = await p.post("/year-starts", { toYearId: toYear });
    expect(first.status).toBe(201);
    expect(first.body).toMatchObject({ status: "running", total: 207 });
    const runId = first.body.id;
    // As if the screen was closed after the first batch: starting again resumes the same run.
    const resumed = await p.post("/year-starts", { toYearId: toYear });
    expect(resumed.body.id).toBe(runId);
    const done = await p.post(`/year-starts/${runId}/continue`);
    expect(done.body).toMatchObject({ status: "done", moved: 2, graduated: 0, leftSchool: 203 });
    expect(done.body.skipped.map((s: { reason: string }) => s.reason).sort()).toEqual([
      "no_decision",
      "summer_school_not_finished",
    ]);
    expect(done.body.skipped.find((s: { studentId: string }) => s.studentId === eve).name).toBe("Eve Start");

    const newClass = await adminSql<{ student_id: string; class_name: string; n: string }>(
      `SELECT e.student_id, c.name AS class_name, count(*) OVER (PARTITION BY e.student_id) AS n FROM enrollments e
       JOIN sections s ON s.id = e.section_id JOIN classes c ON c.id = s.class_id WHERE e.year_id = $1`,
      [toYear],
    );
    expect(newClass.find((r) => r.student_id === kids[0])).toMatchObject({ class_name: "Grade 9", n: "1" });
    expect(newClass.find((r) => r.student_id === kids[1])).toMatchObject({ class_name: "Grade 8", n: "1" });
    expect(newClass.some((r) => r.student_id === kids[2] || r.student_id === eve)).toBe(false);
    const [left] = await adminSql<{ status: string }>(`SELECT status::text FROM students WHERE id = $1`, [
      extras[0],
    ]);
    expect(left!.status).toBe("withdrawn");
  });

  it("a later run picks up a student once their summer school is settled", async () => {
    const p = await signIn(PHONES.rmsOwner);
    await adminSql(`UPDATE promotion_decisions SET decision = 'promote' WHERE student_id = $1`, [kids[2]]);
    const res = await p.post("/year-starts", { toYearId: toYear, sections: { [g9]: g9Section } });
    expect(res.body).toMatchObject({ status: "done", moved: 1 });
    const [n] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM enrollments WHERE year_id = $1 AND student_id = $2`,
      [toYear, kids[2]],
    );
    expect(n!.n).toBe("1");
  });

  it("makes the new year current only on purpose, and closes the old one", async () => {
    const p = await signIn(PHONES.rmsOwner);
    expect((await p.post(`/academic-years/${toYear}/make-current`, {})).status).toBe(400);
    const res = await p.post(`/academic-years/${toYear}/make-current`, { confirm: true });
    expect(res.status).toBe(200);
    const rows = await adminSql<{ id: string; status: string }>(
      `SELECT id, status::text FROM academic_years WHERE school_id = $1`,
      [rms],
    );
    expect(rows.find((r) => r.id === toYear)!.status).toBe("current");
    expect(rows.find((r) => r.id === fromYear)!.status).toBe("closed");
    const [open] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM enrollments WHERE year_id = $1 AND status = 'active'`,
      [fromYear],
    );
    expect(open!.n).toBe("0"); // Eve leaves the old year without a class; staff place her from her page
    const t = await signIn(PHONES.teacherMath);
    expect((await t.post("/year-starts", { toYearId: toYear })).status).toBe(403);
  });
});
