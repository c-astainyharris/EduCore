// Promotion rules and summer school (9.4, STU-13; D62). Grade 9 is cut down to four subjects here
// (the test database is rebuilt each run). Yearly subject averages are written directly.
//   Ann  93 79 91 85  average 87.0 → promote
//   Ben  93 65 91 88  1 red         → promote (1 red allowed by default)
//   Cal  66 65 91 88  2 red         → summer school in Mathematics and English
//   Dee  72 70 71 66  average 69.8  → repeat
//   Eve  93 80 91 —   not complete  → no suggestion
import { beforeAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

let schoolId = "";
let sectionId = "";
let classId = "";
let levelId = "";
let yearId = "";
const ids: Record<string, string> = {};
const subj: Record<string, string> = {};
const CODES = ["MATH", "ENG", "SCI", "HIST"];
const MARKS: Record<string, (number | null)[]> = {
  Ann: [93, 79, 91, 85],
  Ben: [93, 65, 91, 88],
  Cal: [66, 65, 91, 88],
  Dee: [72, 70, 71, 66],
  Eve: [93, 80, 91, null],
};

beforeAll(async () => {
  const [school] = await adminSql<{ id: string }>(`SELECT id FROM schools WHERE code = 'SHA'`);
  schoolId = school!.id;
  const [sec] = await adminSql<{ id: string; class_id: string; level_id: string }>(
    `SELECT s.id, c.id AS class_id, c.level_id FROM sections s JOIN classes c ON c.id = s.class_id WHERE c.school_id = $1 AND c.name = 'Grade 9' AND s.name = 'A'`,
    [schoolId],
  );
  [sectionId, classId, levelId] = [sec!.id, sec!.class_id, sec!.level_id];
  for (const code of CODES) {
    const [r] = await adminSql<{ id: string }>(`SELECT id FROM subjects WHERE school_id = $1 AND code = $2`, [
      schoolId,
      code,
    ]);
    subj[code] = r!.id;
  }
  await adminSql(`DELETE FROM class_subjects WHERE class_id = $1 AND subject_id <> ALL($2::uuid[])`, [
    classId,
    Object.values(subj),
  ]);
  const [year] = await adminSql<{ id: string }>(
    `SELECT id FROM academic_years WHERE school_id = $1 AND status = 'current'`,
    [schoolId],
  );
  yearId = year!.id;
  const [scheme] = await adminSql<{ id: string }>(
    `SELECT id FROM grading_schemes WHERE level_id = $1 ORDER BY version DESC LIMIT 1`,
    [levelId],
  );
  for (const [i, [first, marks]] of Object.entries(MARKS).entries()) {
    const [st] = await adminSql<{ id: string }>(
      `INSERT INTO students (id, school_id, admission_number, first_name, last_name, date_of_birth, sex)
       VALUES (gen_random_uuid(), $1, $2, $3, 'Promo', '2011-02-02', 'male') RETURNING id`,
      [schoolId, `SHA-PR-${i}`, first],
    );
    ids[first] = st!.id;
    await adminSql(
      `INSERT INTO enrollments (id, school_id, student_id, year_id, section_id, starts_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, '2026-09-07')`,
      [schoolId, st!.id, yearId, sectionId],
    );
    for (const [k, code] of CODES.entries()) {
      if (marks[k] === null) continue;
      await adminSql(
        `INSERT INTO student_results (id, school_id, student_id, subject_id, scope, scope_id, value, display, grade, scheme_id, source)
         VALUES (gen_random_uuid(), $1, $2, $3, 'year', $4, $5::numeric, $5::int, NULL, $6, 'own')`,
        [schoolId, st!.id, subj[code], yearId, marks[k], scheme!.id],
      );
    }
  }
});

const row = (rows: { studentId: string }[], who: string) =>
  rows.find((r) => r.studentId === ids[who]) as Record<string, unknown>;
const card = async (who: string) =>
  (
    await adminSql<{
      version: number;
      snapshot: { statusBadge?: string; promotion?: Record<string, string | null> | null };
    }>(
      `SELECT version, snapshot FROM report_cards WHERE student_id = $1 AND scope = 'year' ORDER BY version DESC LIMIT 1`,
      [ids[who]],
    )
  )[0];

describe("promotion suggestions follow the level's rules (D62)", () => {
  it("suggests promote, summer school or repeat from the yearly averages; teachers cannot see it", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p.get(`/promotions?sectionId=${sectionId}`);
    expect(res.status).toBe(200);
    expect(res.body.rules).toEqual({ repeatBelowAverage: 70, redAllowed: 1, summerMaxRed: 3 });
    const rows = res.body.rows;
    expect(row(rows, "Ann")).toMatchObject({ suggestion: "promote", generalAverage: "87.0" });
    expect(row(rows, "Ben")).toMatchObject({ suggestion: "promote", redSubjectIds: [subj.ENG] });
    expect(row(rows, "Cal")).toMatchObject({ suggestion: "conditional", why: "summer_school" });
    expect([...(row(rows, "Cal").redSubjectIds as string[])].sort()).toEqual([subj.MATH!, subj.ENG!].sort());
    expect(row(rows, "Dee")).toMatchObject({
      suggestion: "repeat",
      why: "average_below",
      generalAverage: "69.8",
    });
    expect(row(rows, "Eve")).toMatchObject({ suggestion: null, why: "not_complete" });
    const t = await signIn(PHONES.teacherMath);
    expect((await t.get(`/promotions?sectionId=${sectionId}`)).status).toBe(403);
  });

  it("a school that allows no red mark sends Ben to summer school; the rules are a new version, with a reason", async () => {
    const p = await signIn(PHONES.principal);
    const rules = { passMark: 70, repeatBelowAverage: 70, redAllowed: 0, summerMaxRed: 3 };
    expect((await p.put(`/levels/${levelId}/promotion-rules`, rules)).status).toBe(400); // no reason
    expect(
      (
        await p.put(`/levels/${levelId}/promotion-rules`, {
          ...rules,
          redAllowed: 4,
          reason: "Board decision 2026",
        })
      ).status,
    ).toBe(400);
    const before = (await p.get(`/levels/${levelId}/grading-rules`)).body.version;
    const set = await p.put(`/levels/${levelId}/promotion-rules`, {
      ...rules,
      reason: "Board decision 2026",
    });
    expect(set.body.version).toBe(before + 1);
    const ben = row((await p.get(`/promotions?sectionId=${sectionId}`)).body.rows, "Ben");
    expect(ben).toMatchObject({ suggestion: "conditional", redSubjectIds: [subj.ENG] });
    await p.put(`/levels/${levelId}/promotion-rules`, {
      ...rules,
      redAllowed: 1,
      reason: "Back to the usual rule",
    });
    const r = await signIn(PHONES.registrarFinance);
    expect(
      (await r.put(`/levels/${levelId}/promotion-rules`, { ...rules, reason: "Registrar should not" }))
        .status,
    ).toBe(403);
  });
});

describe("the principal decides; the year's card states it (STU-13, D62)", () => {
  it("decides; a different decision needs a reason; an incomplete student cannot be decided", async () => {
    const p = await signIn(PHONES.principal);
    // The class students move up to, then the year's report cards.
    const [g10] = await adminSql<{ id: string }>(
      `SELECT id FROM classes WHERE school_id = $1 AND name = 'Grade 10'`,
      [schoolId],
    );
    expect((await p.patch(`/classes/${classId}`, { nextClassId: g10!.id })).status).toBe(200);
    const made = await p.post("/report-cards/batch", { sectionId, scope: "year", scopeId: yearId });
    expect(made.body.made).toBe(4); // Eve is not complete

    const body = (decisions: object[]) => ({ sectionId, decisions });
    expect(
      (await p.post("/promotions/decide", body([{ studentId: ids.Ben, decision: "repeat" }]))).status,
    ).toBe(400);
    const notDone = await p.post(
      "/promotions/decide",
      body([{ studentId: ids.Eve, decision: "promote", reason: "Teacher says fine" }]),
    );
    expect(notDone.status).toBe(409);
    const ok = await p.post(
      "/promotions/decide",
      body([
        { studentId: ids.Ann, decision: "promote" },
        { studentId: ids.Ben, decision: "repeat", reason: "Parents asked for another year" },
        { studentId: ids.Cal, decision: "conditional" },
        { studentId: ids.Dee, decision: "repeat" },
      ]),
    );
    expect(ok.status).toBe(200);
    expect(ok.body.overrides).toBe(1);
    expect((await card("Ann"))!.snapshot).toMatchObject({
      statusBadge: "PROMOTED",
      promotion: { promotedTo: "Grade 10" },
    });
    expect((await card("Dee"))!.snapshot.promotion).toMatchObject({ retainedIn: "Grade 9" });
    expect((await card("Cal"))!.snapshot.promotion!.conditionIn).toBe("English, Mathematics");
  });

  it("summer school: a failed subject means repeat; when corrected to a pass, promoted", async () => {
    const p = await signIn(PHONES.principal);
    const put = (who: string, scores: object[]) => p.put(`/promotions/${ids[who]}/summer-school`, { scores });
    expect((await put("Ann", [{ subjectId: subj.MATH, score: 80 }])).status).toBe(409);
    expect((await put("Cal", [{ subjectId: subj.SCI, score: 80 }])).status).toBe(400);
    expect((await put("Cal", [{ subjectId: subj.MATH, score: 75 }])).body.outcome).toBeNull(); // English still to come
    expect((await put("Cal", [{ subjectId: subj.ENG, score: 68 }])).body.outcome).toBe("repeat");
    expect((await card("Cal"))!.snapshot.promotion).toMatchObject({ retainedIn: "Grade 9" });
    expect((await put("Cal", [{ subjectId: subj.ENG, score: 72 }])).body.outcome).toBe("promote");
    const c = await card("Cal");
    expect(c!.snapshot).toMatchObject({ statusBadge: "PROMOTED", promotion: { promotedTo: "Grade 10" } });
    const [d] = await adminSql<{ decision: string; suggestion: string }>(
      `SELECT decision::text, suggestion::text FROM promotion_decisions WHERE student_id = $1`,
      [ids.Cal],
    );
    expect(d).toEqual({ decision: "promote", suggestion: "conditional" });
  });
});
