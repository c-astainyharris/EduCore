// Report cards (11.6, RES-05, RES-07, PRT-09; D59): made by the system when every subject of a
// student's class is released for a term; never by teachers; students and parents print their own.
// Grade 10 is cut down to Mathematics and English for this file (the test database is rebuilt each run).
//   Peter  MATH  P1 80  P2 90  P3 70  exam 60  → semester 75     ENG 60 everywhere → 60
//   Ann    MATH  P1 90  P2 91  P3 92  exam 100 → semester 93     ENG 100 → 100
import { beforeAll, describe, expect, it } from "vitest";
import { adminSql, jobs, PHONES, signIn } from "./helpers.js";

let sectionId = "";
let semesterId = "";
let schoolId = "";
let periodIds: string[] = [];
const ids: Record<string, string> = {};
const sheets: Record<string, string[]> = {}; // code → [P1, P2, P3, exam]

const SCORES: Record<string, Record<string, number[]>> = {
  MATH: { Peter: [80, 90, 70, 60], Ann: [90, 91, 92, 100] },
  ENG: { Peter: [60, 60, 60, 60], Ann: [100, 100, 100, 100] },
};

beforeAll(async () => {
  const [school] = await adminSql<{ id: string }>(`SELECT id FROM schools WHERE code = 'SHA'`);
  schoolId = school!.id;
  const [sec] = await adminSql<{ id: string; class_id: string; level_id: string }>(
    `SELECT s.id, c.id AS class_id, c.level_id FROM sections s JOIN classes c ON c.id = s.class_id WHERE c.school_id = $1 AND c.name = 'Grade 10' AND s.name = 'A'`,
    [schoolId],
  );
  sectionId = sec!.id;
  await adminSql(
    `DELETE FROM class_subjects WHERE class_id = $1 AND subject_id NOT IN (SELECT id FROM subjects WHERE school_id = $2 AND code IN ('MATH','ENG'))`,
    [sec!.class_id, schoolId],
  );
  const [year] = await adminSql<{ id: string }>(
    `SELECT id FROM academic_years WHERE school_id = $1 AND status = 'current'`,
    [schoolId],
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
    [PHONES.teacherMath, schoolId],
  );

  // Peter Doe is the seeded student with his own sign-in; Ann is added here. Both from the first day.
  const [peter] = await adminSql<{ id: string }>(
    `SELECT id FROM students WHERE admission_number = 'SHA-2026-0013'`,
  );
  ids.Peter = peter!.id;
  await adminSql(
    `UPDATE enrollments SET starts_on = '2026-09-07' WHERE student_id = $1 AND status = 'active'`,
    [ids.Peter],
  );
  const [ann] = await adminSql<{ id: string }>(
    `INSERT INTO students (id, school_id, admission_number, first_name, last_name, date_of_birth, sex)
     VALUES (gen_random_uuid(), $1, 'SHA-RC-TEST-1', 'Ann', 'Card', '2010-01-01', 'female') RETURNING id`,
    [schoolId],
  );
  ids.Ann = ann!.id;
  await adminSql(
    `INSERT INTO enrollments (id, school_id, student_id, year_id, section_id, starts_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, '2026-09-07')`,
    [schoolId, ids.Ann, year!.id, sectionId],
  );

  for (const code of Object.keys(SCORES)) {
    const [subj] = await adminSql<{ id: string }>(
      `SELECT id FROM subjects WHERE school_id = $1 AND code = $2`,
      [schoolId, code],
    );
    sheets[code] = [];
    for (let k = 0; k < 4; k++) {
      const exam = k === 3;
      const [gs] = await adminSql<{ id: string }>(
        `INSERT INTO gradesheets (id, school_id, section_id, subject_id, type, period_id, semester_id, scheme_id, teacher_membership_id, teacher_user_id, status, version)
         VALUES (gen_random_uuid(), $1, $2, $3, $4::gradesheet_type, $5, $6, $7, $8, $9, 'submitted', 1) RETURNING id`,
        [
          schoolId,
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
      sheets[code]!.push(gs!.id);
      for (const cat of exam ? ["Exam"] : ["Test", "Quiz", "Homework", "Participation"]) {
        const [a] = await adminSql<{ id: string }>(
          `INSERT INTO assessments (id, school_id, gradesheet_id, category, title, max_score) VALUES (gen_random_uuid(), $1, $2, $3, $3, 100) RETURNING id`,
          [schoolId, gs!.id, cat],
        );
        for (const [first, marks] of Object.entries(SCORES[code]!))
          await adminSql(
            `INSERT INTO assessment_scores (id, school_id, assessment_id, student_id, score) VALUES (gen_random_uuid(), $1, $2, $3, $4)`,
            [schoolId, a!.id, ids[first], marks[k]],
          );
      }
    }
  }
});

const cardsOf = (studentId: string) =>
  adminSql<{
    id: string;
    scope: string;
    version: number;
    reference: string;
    snapshot: Record<string, unknown>;
  }>(
    `SELECT id, scope::text, version, reference, snapshot FROM report_cards WHERE student_id = $1 ORDER BY released_at, version`,
    [studentId],
  );
const listUrl = (scope: string, scopeId: string) =>
  `/report-cards?sectionId=${sectionId}&scope=${scope}&scopeId=${scopeId}`;

describe("report cards are made by the system, not by teachers (D59)", () => {
  it("one subject released is not enough: the card waits for every subject of the class", async () => {
    const p = await signIn(PHONES.principal);
    expect((await p.post(`/gradesheets/${sheets.MATH![0]}/release`, {})).status).toBe(200);
    expect(await cardsOf(ids.Peter!)).toHaveLength(0);
    const list = await p.get(listUrl("period", periodIds[0]!));
    const peter = list.body.rows.find((r: { studentId: string }) => r.studentId === ids.Peter);
    expect(peter).toMatchObject({ state: "not_complete", missing: ["English"], card: null });
  });

  it("when the last subject is released, every complete student gets a card with a reference", async () => {
    const p = await signIn(PHONES.principal);
    expect((await p.post(`/gradesheets/${sheets.ENG![0]}/release`, {})).status).toBe(200);
    const [card] = await cardsOf(ids.Peter!);
    expect(card!.scope).toBe("period");
    expect(card!.reference).toMatch(/^SHA-RC-2026-\d{4}$/);
    const snap = card!.snapshot as {
      subjects: { name: string; periods: (number | null)[] }[];
      student: { name: string };
    };
    expect(snap.student.name).toBe("Peter W. Doe");
    expect(snap.subjects).toHaveLength(2);
    const math = snap.subjects.find((s) => s.name.startsWith("Math"))!;
    expect(math.periods).toEqual([80, null, null, null, null, null]);
    expect(await cardsOf(ids.Ann!)).toHaveLength(1);
    // The worker is asked to keep a PDF of each new card (D67).
    const asked = jobs.sent.filter((j) => j.name === "pdf.report-cards").map((j) => j.data.cardId);
    expect(asked).toContain((card as { id: string }).id);
  });

  it("teachers cannot list, make or open report cards; the registrar can", async () => {
    const t = await signIn(PHONES.teacherMath);
    expect((await t.get(listUrl("period", periodIds[0]!))).status).toBe(403);
    expect(
      (await t.post("/report-cards/batch", { sectionId, scope: "period", scopeId: periodIds[0] })).status,
    ).toBe(403);
    const [card] = await cardsOf(ids.Peter!);
    expect((await t.get(`/report-cards/${card!.id}`)).status).toBe(403);
    const r = await signIn(PHONES.registrarFinance);
    expect((await r.get(`/report-cards/${card!.id}`)).body.snapshot.reference).toBe(card!.reference);
  });

  it("the student prints their own card; another student's card is not found; each opening is logged", async () => {
    const s = await signIn("SHA-2026-0013");
    const list = await s.get(`/portal/students/${ids.Peter}/report-cards`);
    expect(list.status).toBe(200);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].term).toBe("Period 1");
    const open = await s.get(`/portal/report-cards/${list.body.data[0].id}`);
    expect(open.status).toBe(200);
    expect(open.body.snapshot.student.admissionNumber).toBe("SHA-2026-0013");
    const [ann] = await cardsOf(ids.Ann!);
    expect((await s.get(`/portal/report-cards/${ann!.id}`)).status).toBe(404);
    const [log] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM portal_download_logs WHERE document_kind = 'report_card' AND student_id = $1`,
      [ids.Peter],
    );
    expect(Number(log!.n)).toBeGreaterThanOrEqual(1);
  });

  it("'make again' changes nothing when nothing changed; a change adds version 2 and keeps version 1", async () => {
    const p = await signIn(PHONES.principal);
    const body = { sectionId, scope: "period", scopeId: periodIds[0] };
    expect((await p.post("/report-cards/batch", body)).body).toMatchObject({
      unchanged: 2,
      made: 0,
      new_version: 0,
    });
    await adminSql(
      `INSERT INTO student_period_marks (id, school_id, student_id, period_id, conduct_code, progress_code, entered_by)
       SELECT gen_random_uuid(), $1, $2, $3, 'E', 'G', id FROM users WHERE phone = $4`,
      [schoolId, ids.Peter, periodIds[0], PHONES.teacherMath],
    );
    expect((await p.post("/report-cards/batch", body)).body).toMatchObject({ new_version: 1, unchanged: 1 });
    const cards = await cardsOf(ids.Peter!);
    expect(cards.map((c) => c.version)).toEqual([1, 2]);
    expect((cards[1]!.snapshot as { conduct: (string | null)[] }).conduct[0]).toBe("E");
    const old = await p.get(`/report-cards/${cards[0]!.id}`);
    expect(old.body.snapshot.replaced).toBe(true);
    expect(old.body.versions).toHaveLength(2);
    const s = await signIn("SHA-2026-0013");
    const list = await s.get(`/portal/students/${ids.Peter}/report-cards`);
    expect(list.body.data.map((c: { version: number }) => c.version)).toEqual([2]);
  });

  it("releasing the rest of the semester makes the period cards and the semester card with the hand-worked figures", async () => {
    const p = await signIn(PHONES.principal);
    for (const k of [1, 2])
      await p.post("/gradesheets/release-section", { sectionId, periodId: periodIds[k] });
    for (const code of ["MATH", "ENG"])
      expect((await p.post(`/gradesheets/${sheets[code]![3]}/release`, {})).status).toBe(200);
    const cards = await cardsOf(ids.Peter!);
    expect(cards.filter((c) => c.scope === "period")).toHaveLength(4); // P1 v1, P1 v2, P2, P3
    const sem = cards.find((c) => c.scope === "semester")!;
    const subj = (
      sem.snapshot as {
        subjects: {
          name: string;
          periods: (number | null)[];
          exams: (number | null)[];
          semesterAverages: (number | null)[];
        }[];
      }
    ).subjects;
    const math = subj.find((s) => s.name.startsWith("Math"))!;
    expect(math.periods).toEqual([80, 90, 70, null, null, null]);
    expect(math.exams).toEqual([60, null]);
    expect(math.semesterAverages).toEqual([75, null]);
    expect(subj.find((s) => s.name === "English")!.semesterAverages).toEqual([60, null]);
    expect(cards.some((c) => c.scope === "year")).toBe(false); // 2nd semester still to come
  });
});
