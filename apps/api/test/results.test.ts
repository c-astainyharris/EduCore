// Results: semester results only when every piece is released, mid-year joiner, the class
// grid, releasing a whole class, and the Excel broadsheet (11.4, RES-05, RES-07, RES-08, T21, D58).
// Hand-worked figures (exam weight 0.25, each period = the student's score in all four categories):
//   MATH  Ann  P1 80  P2 90  P3 70  exam 60   → periods 80.00 → 80 × .75 + 60 × .25 = 75.00 → 75
//         Ben  P1 90  P2 91  P3 92  exam 100  → 91.00 → 68.25 + 25 = 93.25 → 93
//         Joy  joins in Period 2: P2 70  P3 75  exam 69 → 72.50 → 54.375 + 17.25 = 71.625 → 71.63 → 72
//   ENG   Ann 60 everywhere → 60; Ben 100 → 100; Joy 50 → 50
import ExcelJS from "exceljs";
import { beforeAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

let sectionId = "";
let semesterId = "";
let periodIds: string[] = [];
const ids: Record<string, string> = {};
const sheetIds: { exam: string[]; period: string[] } = { exam: [], period: [] };

const SCORES: Record<string, Record<string, (number | null)[]>> = {
  // [P1, P2, P3, exam]; null = not on that gradesheet
  MATH: { Ann: [80, 90, 70, 60], Ben: [90, 91, 92, 100], Joy: [null, 70, 75, 69] },
  ENG: { Ann: [60, 60, 60, 60], Ben: [100, 100, 100, 100], Joy: [null, 50, 50, 50] },
};

beforeAll(async () => {
  const [school] = await adminSql<{ id: string }>(`SELECT id FROM schools WHERE code = 'SHA'`);
  const [sec] = await adminSql<{ id: string; level_id: string }>(
    `SELECT s.id, c.level_id FROM sections s JOIN classes c ON c.id = s.class_id WHERE c.school_id = $1 AND c.name = 'Grade 8' AND s.name = 'A'`,
    [school!.id],
  );
  sectionId = sec!.id;
  const [year] = await adminSql<{ id: string }>(
    `SELECT id FROM academic_years WHERE school_id = $1 AND status = 'current'`,
    [school!.id],
  );
  const [sem] = await adminSql<{ id: string }>(
    `SELECT id FROM semesters WHERE year_id = $1 AND sequence = 1`,
    [year!.id],
  );
  semesterId = sem!.id;
  periodIds = (
    await adminSql<{ id: string }>(
      `SELECT id FROM marking_periods WHERE semester_id = $1 ORDER BY sequence`,
      [semesterId],
    )
  ).map((p) => p.id);
  const [scheme] = await adminSql<{ id: string }>(
    `SELECT id FROM grading_schemes WHERE level_id = $1 ORDER BY version DESC LIMIT 1`,
    [sec!.level_id],
  );
  const [teacher] = await adminSql<{ mid: string; uid: string }>(
    `SELECT m.id AS mid, u.id AS uid FROM school_memberships m JOIN users u ON u.id = m.user_id WHERE u.phone = $1 AND m.school_id = $2`,
    [PHONES.teacherMath, school!.id],
  );

  for (const [i, [first, startsOn]] of (
    [
      ["Ann", "2026-09-07"],
      ["Ben", "2026-09-07"],
      ["Joy", "2026-10-19"],
    ] as const
  ).entries()) {
    const [st] = await adminSql<{ id: string }>(
      `INSERT INTO students (id, school_id, admission_number, first_name, last_name, date_of_birth, sex)
       VALUES (gen_random_uuid(), $1, $2, $3, 'Results', '2013-01-01', 'female') RETURNING id`,
      [school!.id, `SHA-RES-${Date.now().toString().slice(-5)}${i}`, first],
    );
    ids[first] = st!.id;
    await adminSql(
      `INSERT INTO enrollments (id, school_id, student_id, year_id, section_id, starts_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, $5)`,
      [school!.id, st!.id, year!.id, sectionId, startsOn],
    );
  }

  for (const code of Object.keys(SCORES)) {
    const [subj] = await adminSql<{ id: string }>(
      `SELECT id FROM subjects WHERE school_id = $1 AND code = $2`,
      [school!.id, code],
    );
    for (let k = 0; k < 4; k++) {
      const exam = k === 3;
      const [gs] = await adminSql<{ id: string }>(
        `INSERT INTO gradesheets (id, school_id, section_id, subject_id, type, period_id, semester_id, scheme_id, teacher_membership_id, teacher_user_id, status, version)
         VALUES (gen_random_uuid(), $1, $2, $3, $4::gradesheet_type, $5, $6, $7, $8, $9, 'submitted', 1) RETURNING id`,
        [
          school!.id,
          sectionId,
          subj!.id,
          exam ? "exam" : "period",
          exam ? null : periodIds[k],
          exam ? semesterId : null,
          scheme!.id,
          teacher!.mid,
          teacher!.uid,
        ],
      );
      sheetIds[exam ? "exam" : "period"].push(gs!.id);
      const cats = exam ? ["Exam"] : ["Test", "Quiz", "Homework", "Participation"];
      for (const cat of cats) {
        const [a] = await adminSql<{ id: string }>(
          `INSERT INTO assessments (id, school_id, gradesheet_id, category, title, max_score) VALUES (gen_random_uuid(), $1, $2, $3, $3, 100) RETURNING id`,
          [school!.id, gs!.id, cat],
        );
        for (const [first, marks] of Object.entries(SCORES[code]!)) {
          if (marks[k] === null) continue;
          await adminSql(
            `INSERT INTO assessment_scores (id, school_id, assessment_id, student_id, score) VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
            [school!.id, a!.id, ids[first], marks[k]],
          );
        }
      }
    }
  }
});

const semesterRows = () =>
  adminSql<{ first_name: string; code: string; value: string; display: number }>(
    `SELECT s.first_name, su.code, r.value::text, r.display FROM student_results r JOIN students s ON s.id = r.student_id
     JOIN subjects su ON su.id = r.subject_id WHERE r.scope = 'semester' AND r.scope_id = $1 AND r.student_id = ANY($2::uuid[])`,
    [semesterId, Object.values(ids)],
  );

describe("results (11.4, RES-05, RES-08)", () => {
  it("releasing the three periods for the class gives period results but no semester result yet", async () => {
    const p = await signIn(PHONES.principal);
    for (const periodId of periodIds) {
      const res = await p.post("/gradesheets/release-section", { sectionId, periodId });
      expect(res.status).toBe(200);
      expect(res.body.released).toBe(2);
    }
    expect(await semesterRows()).toHaveLength(0);

    const grid = await p.get(`/results?sectionId=${sectionId}&scope=semester&scopeId=${semesterId}`);
    expect(grid.status).toBe(200);
    const ann = grid.body.rows.find((r: { name: string }) => r.name === "Ann Results");
    const math = grid.body.subjects.find((s: { code: string }) => s.code === "MATH");
    expect(ann.cells[math.id].state).toBe("not_complete");
    expect(grid.body.subjectStatus.find((s: { subjectId: string }) => s.subjectId === math.id).waiting).toBe(
      1,
    );
  });

  it("Period 1 shows 'Not enrolled' for the student who joined in Period 2 (T21)", async () => {
    const p = await signIn(PHONES.principal);
    const grid = await p.get(`/results?sectionId=${sectionId}&scope=period&scopeId=${periodIds[0]}`);
    const joy = grid.body.rows.find((r: { name: string }) => r.name === "Joy Results");
    expect(joy).toBeUndefined(); // not in the class during Period 1
    const p2 = await p.get(`/results?sectionId=${sectionId}&scope=period&scopeId=${periodIds[1]}`);
    const joy2 = p2.body.rows.find((r: { name: string }) => r.name === "Joy Results");
    const math = p2.body.subjects.find((s: { code: string }) => s.code === "MATH");
    expect(joy2.cells[math.id].display).toBe(70);
  });

  it("releasing the exams completes the semester, with the hand-worked figures", async () => {
    const p = await signIn(PHONES.principal);
    for (const id of sheetIds.exam) expect((await p.post(`/gradesheets/${id}/release`, {})).status).toBe(200);
    const rows = await semesterRows();
    const get = (first: string, code: string) => rows.find((r) => r.first_name === first && r.code === code)!;
    expect(get("Ann", "MATH")).toMatchObject({ value: "75.00", display: 75 });
    expect(get("Ben", "MATH")).toMatchObject({ value: "93.25", display: 93 });
    expect(get("Joy", "MATH")).toMatchObject({ value: "71.63", display: 72 });
    expect(get("Ann", "ENG").display).toBe(60);
    expect(get("Joy", "ENG").display).toBe(50);
    // The year needs the 2nd semester too, so there is no year result yet.
    const [year] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM student_results WHERE scope = 'year' AND student_id = ANY($1::uuid[])`,
      [Object.values(ids)],
    );
    expect(year!.n).toBe("0");
  });

  it("the grid gives each student's aggregate and average; failing marks are marked; no position unless ranking is on", async () => {
    const p = await signIn(PHONES.principal);
    const g = (await p.get(`/results?sectionId=${sectionId}&scope=semester&scopeId=${semesterId}`)).body;
    const math = g.subjects.find((s: { code: string }) => s.code === "MATH").id;
    const joy = g.rows.find((r: { name: string }) => r.name === "Joy Results");
    expect(joy.cells[math]).toMatchObject({ display: 72, passed: true, grade: "C", value: "71.63" });
    expect(joy.aggregate).toBe(122); // 72 + 50
    expect(joy.average).toBe("61.0");
    expect(joy.failed).toBe(1);
    expect(joy.complete).toBe(false); // the other seven subjects have nothing yet
    expect(g.ranked).toBe(false);
    expect(joy.position).toBeNull();
  });

  it("with ranking on, positions use the unrounded mean; nobody missing a subject is ranked", async () => {
    const p = await signIn(PHONES.principal);
    const [scheme] = await adminSql<{ id: string }>(
      `SELECT g.scheme_id AS id FROM gradesheets g WHERE g.id = $1`,
      [sheetIds.exam[0]],
    );
    await adminSql(
      `UPDATE grading_schemes SET definition = definition || '{"rankingEnabled": true}' WHERE id = $1`,
      [scheme!.id],
    );
    try {
      const g = (await p.get(`/results?sectionId=${sectionId}&scope=semester&scopeId=${semesterId}`)).body;
      expect(g.ranked).toBe(true);
      const math = g.subjects.find((s: { code: string }) => s.code === "MATH").id;
      const by = (n: string) => g.rows.find((r: { name: string }) => r.name === `${n} Results`);
      expect(by("Ben").cells[math].rank).toBe(1);
      expect(by("Ann").cells[math].rank).toBe(2);
      expect(by("Joy").cells[math].rank).toBe(3);
      expect(by("Ann").position).toBeNull(); // other subjects not complete
    } finally {
      await adminSql(
        `UPDATE grading_schemes SET definition = definition || '{"rankingEnabled": false}' WHERE id = $1`,
        [scheme!.id],
      );
    }
  });

  it("the Excel broadsheet has the same figures; a teacher of another class gets nothing", async () => {
    const p = await signIn(PHONES.principal);
    const res = await p
      .get(`/broadsheets?sectionId=${sectionId}&scope=semester&scopeId=${semesterId}`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks)));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("spreadsheetml");
    expect(res.headers["content-disposition"]).toContain("Broadsheet Grade 8");
    const wb = new ExcelJS.Workbook();
    await wb.xlsx.load(res.body as unknown as ArrayBuffer);
    const ws = wb.worksheets[0]!;
    const header = (ws.getRow(3).values as unknown[]).slice(1);
    const mathCol =
      header.indexOf("Mathematics") + 1 || header.findIndex((h) => String(h).startsWith("Math")) + 1;
    const joyRow = ws
      .getRows(4, ws.rowCount)!
      .find((r) => String(r.getCell(2).value).startsWith("Joy Results"))!;
    expect(joyRow.getCell(mathCol).value).toBe(72);

    const t = await signIn(PHONES.teacherScience);
    const own = await t.get(`/results?sectionId=${sectionId}&scope=semester&scopeId=${semesterId}`);
    expect([403, 404]).toContain(own.status);
  });

  it("releasing a whole class skips gradesheets the releaser entered (SOD-02)", async () => {
    const p = await signIn(PHONES.principal);
    const me = (await p.get("/auth/me")).body.user.id as string;
    const [gs] = await adminSql<{ id: string }>(
      `INSERT INTO gradesheets (id, school_id, section_id, subject_id, type, period_id, scheme_id, teacher_membership_id, teacher_user_id, status, version)
       SELECT gen_random_uuid(), g.school_id, g.section_id, su.id, 'period', g.period_id, g.scheme_id, g.teacher_membership_id, $1, 'submitted', 1
       FROM gradesheets g JOIN subjects su ON su.school_id = g.school_id AND su.code = 'SCI' WHERE g.id = $2 RETURNING id`,
      [me, sheetIds.period[0]],
    );
    const res = await p.post("/gradesheets/release-section", { sectionId, periodId: periodIds[0] });
    expect(res.body.released).toBe(0);
    expect(res.body.skipped.map((s: { id: string }) => s.id)).toContain(gs!.id);
  });
});
