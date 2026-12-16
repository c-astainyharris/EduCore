// Conduct, progress and remarks (D53, RES-09, D60): the class teacher fills their own class per
// period; the principal fills any class and adds semester remarks; report cards already made are
// updated by the system; the school can turn the conduct rows off.
import { beforeAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

let schoolId = "";
let p1 = "";
let sem1 = "";
const sec: Record<string, string> = {};
let cardStudent = "";

const sectionOf = async (cls: string) =>
  (
    await adminSql<{ id: string }>(
      `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id WHERE c.school_id = $1 AND c.name = $2 AND s.name = 'A'`,
      [schoolId, cls],
    )
  )[0]!.id;
const rosterOf = async (sectionId: string) =>
  (
    await adminSql<{ student_id: string }>(
      `SELECT student_id FROM enrollments WHERE section_id = $1 AND status = 'active'`,
      [sectionId],
    )
  ).map((r) => r.student_id);

beforeAll(async () => {
  const [school] = await adminSql<{ id: string }>(`SELECT id FROM schools WHERE code = 'SHA'`);
  schoolId = school!.id;
  const [year] = await adminSql<{ id: string }>(
    `SELECT id FROM academic_years WHERE school_id = $1 AND status = 'current'`,
    [schoolId],
  );
  const [s] = await adminSql<{ id: string }>(`SELECT id FROM semesters WHERE year_id = $1 AND sequence = 1`, [
    year!.id,
  ]);
  sem1 = s!.id;
  const [p] = await adminSql<{ id: string }>(
    `SELECT id FROM marking_periods WHERE semester_id = $1 AND sequence = 1`,
    [sem1],
  );
  p1 = p!.id;
  sec.g7 = await sectionOf("Grade 7");
  sec.g10 = await sectionOf("Grade 10");
  sec.g11 = await sectionOf("Grade 11");

  // Grade 11 with one subject and one student, so that releasing Period 1 makes a report card.
  const [cls] = await adminSql<{ class_id: string; level_id: string }>(
    `SELECT c.id AS class_id, c.level_id FROM sections s JOIN classes c ON c.id = s.class_id WHERE s.id = $1`,
    [sec.g11],
  );
  const [math] = await adminSql<{ id: string }>(
    `SELECT id FROM subjects WHERE school_id = $1 AND code = 'MATH'`,
    [schoolId],
  );
  await adminSql(`DELETE FROM class_subjects WHERE class_id = $1 AND subject_id <> $2`, [
    cls!.class_id,
    math!.id,
  ]);
  const [st] = await adminSql<{ id: string }>(
    `INSERT INTO students (id, school_id, admission_number, first_name, last_name, date_of_birth, sex)
     VALUES (gen_random_uuid(), $1, 'SHA-CR-TEST-1', 'Ruth', 'Remark', '2009-04-04', 'female') RETURNING id`,
    [schoolId],
  );
  cardStudent = st!.id;
  await adminSql(
    `INSERT INTO enrollments (id, school_id, student_id, year_id, section_id, starts_on) VALUES (gen_random_uuid(), $1, $2, $3, $4, '2026-09-07')`,
    [schoolId, cardStudent, year!.id, sec.g11],
  );
  const [scheme] = await adminSql<{ id: string }>(
    `SELECT id FROM grading_schemes WHERE level_id = $1 ORDER BY version DESC LIMIT 1`,
    [cls!.level_id],
  );
  const [teacher] = await adminSql<{ mid: string; uid: string }>(
    `SELECT m.id AS mid, u.id AS uid FROM school_memberships m JOIN users u ON u.id = m.user_id WHERE u.phone = $1 AND m.school_id = $2`,
    [PHONES.teacherMath, schoolId],
  );
  const [gs] = await adminSql<{ id: string }>(
    `INSERT INTO gradesheets (id, school_id, section_id, subject_id, type, period_id, scheme_id, teacher_membership_id, teacher_user_id, status, version)
     VALUES (gen_random_uuid(), $1, $2, $3, 'period', $4, $5, $6, $7, 'submitted', 1) RETURNING id`,
    [schoolId, sec.g11, math!.id, p1, scheme!.id, teacher!.mid, teacher!.uid],
  );
  for (const cat of ["Test", "Quiz", "Homework", "Participation"]) {
    const [a] = await adminSql<{ id: string }>(
      `INSERT INTO assessments (id, school_id, gradesheet_id, category, title, max_score) VALUES (gen_random_uuid(), $1, $2, $3, $3, 100) RETURNING id`,
      [schoolId, gs!.id, cat],
    );
    await adminSql(
      `INSERT INTO assessment_scores (id, school_id, assessment_id, student_id, score) VALUES (gen_random_uuid(), $1, $2, $3, 85)`,
      [schoolId, a!.id, cardStudent],
    );
  }
  const principal = await signIn(PHONES.principal);
  expect((await principal.post(`/gradesheets/${gs!.id}/release`, {})).status).toBe(200);
});

const cards = () =>
  adminSql<{ version: number; snapshot: { conduct?: (string | null)[]; teacherComment?: string | null } }>(
    `SELECT version, snapshot FROM report_cards WHERE student_id = $1 AND scope = 'period' ORDER BY version`,
    [cardStudent],
  );

describe("conduct, progress and remarks (D53, RES-09)", () => {
  it("the class teacher sees only the classes they are class teacher of", async () => {
    const t = await signIn(PHONES.teacherMath);
    const res = await t.get("/class-reports/sections");
    expect(res.status).toBe(200);
    const labels = res.body.sections.map((s: { label: string }) => s.label);
    expect(labels).toContain("Grade 7A");
    expect(labels).not.toContain("Grade 10"); // Grace is class teacher there, not Samuel
    expect(res.body.principal).toBe(false);
  });

  it("the class teacher saves conduct, progress and a remark for their class, audited", async () => {
    const t = await signIn(PHONES.teacherMath);
    const [first, second] = await rosterOf(sec.g7!);
    const save = await t.put("/class-reports", {
      sectionId: sec.g7,
      scope: "period",
      scopeId: p1,
      rows: [
        { studentId: first, conduct: "E", progress: "G", remark: "Always ready to help others." },
        { studentId: second, conduct: "S", progress: null, remark: null },
      ],
    });
    expect(save.status).toBe(200);
    expect(save.body.saved).toBe(2);
    const view = await t.get(`/class-reports?sectionId=${sec.g7}&scope=period&scopeId=${p1}`);
    const a = view.body.rows.find((r: { studentId: string }) => r.studentId === first);
    expect(a).toMatchObject({ conduct: "E", progress: "G", remark: "Always ready to help others." });
    // Saving again replaces, never duplicates.
    await t.put("/class-reports", {
      sectionId: sec.g7,
      scope: "period",
      scopeId: p1,
      rows: [{ studentId: first, remark: "Improved a lot." }],
    });
    const [n] = await adminSql<{ n: string }>(`SELECT count(*) AS n FROM comments WHERE student_id = $1`, [
      first,
    ]);
    expect(n!.n).toBe("1");
    const [log] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM audit_logs WHERE action = 'class_report.save' AND target_id = $1`,
      [sec.g7],
    );
    expect(Number(log!.n)).toBeGreaterThanOrEqual(2);
  });

  it("a teacher cannot fill another class or write the principal's semester remark", async () => {
    const t = await signIn(PHONES.teacherMath);
    const [student] = await rosterOf(sec.g10!);
    expect(
      (
        await t.put("/class-reports", {
          sectionId: sec.g10,
          scope: "period",
          scopeId: p1,
          rows: [{ studentId: student, conduct: "E" }],
        })
      ).status,
    ).toBe(403);
    const [mine] = await rosterOf(sec.g7!);
    expect(
      (
        await t.put("/class-reports", {
          sectionId: sec.g7,
          scope: "semester",
          scopeId: sem1,
          rows: [{ studentId: mine, remark: "Good" }],
        })
      ).status,
    ).toBe(403);
  });

  it("refuses unknown marks, remarks over 300 letters, and students from another class", async () => {
    const t = await signIn(PHONES.teacherMath);
    const [mine] = await rosterOf(sec.g7!);
    const [other] = await rosterOf(sec.g10!);
    const put = (rows: object[]) =>
      t.put("/class-reports", { sectionId: sec.g7, scope: "period", scopeId: p1, rows });
    expect((await put([{ studentId: mine, conduct: "X" }])).status).toBe(400);
    expect((await put([{ studentId: mine, remark: "a".repeat(301) }])).status).toBe(400);
    expect((await put([{ studentId: other, conduct: "E" }])).status).toBe(400);
  });

  it("the principal's marks and remarks go onto the report card already made, as a new version (D60)", async () => {
    expect((await cards()).map((c) => c.version)).toEqual([1]);
    const p = await signIn(PHONES.principal);
    const save = await p.put("/class-reports", {
      sectionId: sec.g11,
      scope: "period",
      scopeId: p1,
      rows: [{ studentId: cardStudent, conduct: "E", progress: "E", remark: "A fine start to the year." }],
    });
    expect(save.body.cardsUpdated).toBe(1);
    const semRemark = await p.put("/class-reports", {
      sectionId: sec.g11,
      scope: "semester",
      scopeId: sem1,
      rows: [{ studentId: cardStudent, remark: "Promising student." }],
    });
    expect(semRemark.status).toBe(200);
    const all = await cards();
    const last = all.at(-1)!;
    expect(last.version).toBe(3);
    expect(last.snapshot.conduct![0]).toBe("E");
    expect(last.snapshot.teacherComment).toBe("A fine start to the year.");
    expect((last.snapshot as { principalComment?: string }).principalComment).toBe("Promising student.");
  });

  it("with the conduct rows turned off, cards leave them out (D53)", async () => {
    const owner = await signIn(PHONES.principal);
    const off = await owner.patch("/school/settings", {
      report_card_conduct_rows: false,
      reason: "We do not grade conduct",
    });
    expect(off.status).toBe(200);
    try {
      expect((await owner.get("/class-reports/sections")).body.conductRows).toBe(false);
      const remake = await owner.post("/report-cards/batch", {
        sectionId: sec.g11,
        scope: "period",
        scopeId: p1,
      });
      expect(remake.body.new_version).toBe(1);
      const last = (await cards()).at(-1)!;
      expect(last.snapshot.conduct).toBeUndefined();
      expect(last.snapshot.teacherComment).toBe("A fine start to the year.");
    } finally {
      await owner.patch("/school/settings", {
        report_card_conduct_rows: true,
        reason: "Back on for other tests",
      });
    }
  });
});
