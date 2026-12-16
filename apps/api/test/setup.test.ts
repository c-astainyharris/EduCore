// School setup (SCH-03, SCH-04, SCH-06; D61): the school makes its own classes, sections and
// subjects, chooses each class's subjects, and assigns teachers to subjects the class takes.
// A teacher can open a gradesheet only for a subject they are assigned in that class.
import { beforeAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

let levelId = "";
let classId = "";
let sectionA = "";
const subj: Record<string, string> = {};
let p1 = "";

const membershipOf = async (phone: string) =>
  (
    await adminSql<{ id: string }>(
      `SELECT m.id FROM school_memberships m JOIN users u ON u.id = m.user_id JOIN schools s ON s.id = m.school_id WHERE u.phone = $1 AND s.code = 'SHA'`,
      [phone],
    )
  )[0]!.id;

beforeAll(async () => {
  const [lvl] = await adminSql<{ id: string }>(
    `SELECT l.id FROM levels l JOIN schools s ON s.id = l.school_id WHERE s.code = 'SHA' AND l.stage = 'senior_high' LIMIT 1`,
  );
  levelId = lvl!.id;
  for (const code of ["MATH", "ENG"]) {
    const [r] = await adminSql<{ id: string }>(
      `SELECT su.id FROM subjects su JOIN schools s ON s.id = su.school_id WHERE s.code = 'SHA' AND su.code = $1`,
      [code],
    );
    subj[code] = r!.id;
  }
  const [p] = await adminSql<{ id: string }>(
    `SELECT mp.id FROM marking_periods mp JOIN schools s ON s.id = mp.school_id WHERE s.code = 'SHA' AND mp.name = 'Period 1'`,
  );
  p1 = p!.id;
});

describe("classes and sections (SCH-03)", () => {
  it("the registrar adds a class with two sections; the same name twice is refused", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/classes", { levelId, name: "Grade 12 Science", sections: ["a", "B"] });
    expect(res.status).toBe(201);
    classId = res.body.id;
    expect((await r.post("/classes", { levelId, name: "grade 12 science" })).status).toBe(409);
    const levels = (await r.get("/levels")).body.data as {
      classes: { id: string; sections: { id: string; label: string }[] }[];
    }[];
    const cls = levels.flatMap((l) => l.classes).find((c) => c.id === classId)!;
    expect(cls.sections.map((s) => s.label)).toEqual(["Grade 12 ScienceA", "Grade 12 ScienceB"]);
    sectionA = cls.sections[0]!.id;
  });

  it("adds and stops using a section; a class keeps at least one; teachers cannot change setup", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const c = await r.post("/sections", { classId, name: "c" });
    expect(c.status).toBe(201);
    expect((await r.post("/sections", { classId, name: "C" })).status).toBe(409);
    expect((await r.post(`/sections/${c.body.id}/archive`)).status).toBe(200);
    const one = await r.post("/classes", { levelId, name: "Grade 12 Arts" });
    const [only] = await adminSql<{ id: string }>(`SELECT id FROM sections WHERE class_id = $1`, [
      one.body.id,
    ]);
    const last = await r.post(`/sections/${only!.id}/archive`);
    expect(last.status).toBe(409);
    expect(last.body.error.details.reason).toBe("last_section");
    const t = await signIn(PHONES.teacherMath);
    expect((await t.post("/classes", { levelId, name: "Grade 13" })).status).toBe(403);
  });

  it("a class with students cannot be stopped", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const [g7] = await adminSql<{ id: string }>(
      `SELECT c.id FROM classes c JOIN schools s ON s.id = c.school_id WHERE s.code = 'SHA' AND c.name = 'Grade 7'`,
    );
    const res = await r.post(`/classes/${g7!.id}/archive`);
    expect(res.status).toBe(409);
    expect(res.body.error.details.reason).toBe("class_has_students");
  });
});

describe("subjects and the subjects of a class (SCH-04)", () => {
  it("adds a subject with a short code; a code used twice is refused", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/subjects", { code: "agri", name: "Agriculture" });
    expect(res.status).toBe(201);
    subj.AGRI = res.body.id;
    const [row] = await adminSql<{ code: string }>(`SELECT code FROM subjects WHERE id = $1`, [res.body.id]);
    expect(row!.code).toBe("AGRI");
    expect((await r.post("/subjects", { code: "AGRI", name: "Farming" })).status).toBe(409);
  });

  it("sets the class's subjects in order; skill areas are refused for a number-grading level", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const put = await r.put(`/classes/${classId}/subjects`, {
      subjects: [
        { subjectId: subj.MATH, isCore: true },
        { subjectId: subj.AGRI, isCore: false },
      ],
    });
    expect(put.status).toBe(200);
    const got = await r.get(`/classes/${classId}/subjects`);
    expect(got.body.data.map((s: { code: string; isCore: boolean }) => [s.code, s.isCore])).toEqual([
      ["MATH", true],
      ["AGRI", false],
    ]);
    const skill = await r.post("/subjects", { code: "MOTOR", name: "Motor skills", kind: "skill_area" });
    expect(
      (await r.put(`/classes/${classId}/subjects`, { subjects: [{ subjectId: skill.body.id }] })).status,
    ).toBe(400);
  });

  it("a subject with gradesheets this year cannot be taken off the class", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const [g7] = await adminSql<{ id: string }>(
      `SELECT c.id FROM classes c JOIN schools s ON s.id = c.school_id WHERE s.code = 'SHA' AND c.name = 'Grade 7'`,
    );
    const current = (await r.get(`/classes/${g7!.id}/subjects`)).body.data as {
      subjectId: string;
      code: string;
    }[];
    const res = await r.put(`/classes/${g7!.id}/subjects`, {
      subjects: current.filter((s) => s.code !== "MATH").map((s) => ({ subjectId: s.subjectId })),
    });
    expect(res.status).toBe(409);
    expect(res.body.error.details.reason).toBe("subject_has_grades");
  });
});

describe("teacher assignments (SCH-06, D61)", () => {
  it("assigns a teacher only to subjects the class takes, and only staff who can enter grades", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const view = await r.get(`/sections/${sectionA}/teachers`);
    expect(view.status).toBe(200);
    const samuel = await membershipOf(PHONES.teacherMath);
    expect(view.body.candidates.map((c: { membershipId: string }) => c.membershipId)).toContain(samuel);
    expect(view.body.subjects.map((s: { code: string }) => s.code)).toEqual(["MATH", "AGRI"]);
    const notTaken = await r.put(`/sections/${sectionA}/teachers`, {
      classTeacherMembershipId: null,
      subjects: [{ subjectId: subj.ENG, membershipId: samuel }],
    });
    expect(notTaken.status).toBe(400);
    const principal = await membershipOf(PHONES.principal);
    const notTeacher = await r.put(`/sections/${sectionA}/teachers`, {
      classTeacherMembershipId: principal,
      subjects: [],
    });
    expect(notTeacher.status).toBe(400);
    const ok = await r.put(`/sections/${sectionA}/teachers`, {
      classTeacherMembershipId: samuel,
      subjects: [{ subjectId: subj.MATH, membershipId: samuel }],
    });
    expect(ok.status).toBe(200);
  });

  it("the teacher can open a gradesheet for their subject only; the class appears in their conduct list", async () => {
    const t = await signIn(PHONES.teacherMath);
    const math = await t.post("/gradesheets", {
      sectionId: sectionA,
      subjectId: subj.MATH,
      type: "period",
      periodId: p1,
    });
    expect(math.status).toBe(201);
    const agri = await t.post("/gradesheets", {
      sectionId: sectionA,
      subjectId: subj.AGRI,
      type: "period",
      periodId: p1,
    });
    expect(agri.status).toBe(403);
    const mine = await t.get("/class-reports/sections");
    expect(mine.body.sections.map((s: { id: string }) => s.id)).toContain(sectionA);
  });

  it("a new teacher for the subject takes over the gradesheet not yet sent", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const moses = await membershipOf(PHONES.teacherScience);
    const samuel = await membershipOf(PHONES.teacherMath);
    const res = await r.put(`/sections/${sectionA}/teachers`, {
      classTeacherMembershipId: samuel,
      subjects: [{ subjectId: subj.MATH, membershipId: moses }],
    });
    expect(res.status).toBe(200);
    const [gs] = await adminSql<{ id: string; teacher_membership_id: string }>(
      `SELECT id, teacher_membership_id FROM gradesheets WHERE section_id = $1 AND subject_id = $2`,
      [sectionA, subj.MATH],
    );
    expect(gs!.teacher_membership_id).toBe(moses);
    const t = await signIn(PHONES.teacherMath);
    expect((await t.get(`/gradesheets/${gs!.id}`)).status).toBe(404);
    const m = await signIn(PHONES.teacherScience);
    expect((await m.get(`/gradesheets/${gs!.id}`)).status).toBe(200);
    const [log] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM audit_logs WHERE action = 'section.teachers' AND target_id = $1`,
      [sectionA],
    );
    expect(Number(log!.n)).toBe(2);
  });

  it("stopping a class takes it off its teachers' lists", async () => {
    const r = await signIn(PHONES.registrarFinance);
    expect((await r.post(`/classes/${classId}/archive`)).status).toBe(200);
    const t = await signIn(PHONES.teacherMath);
    const mine = await t.get("/class-reports/sections");
    expect(mine.body.sections.map((s: { id: string }) => s.id)).not.toContain(sectionA);
    const att = await t.get("/attendance/sections");
    expect(att.body.data.map((s: { label: string }) => s.label)).toEqual(["Grade 7A"]);
    const [n] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM teacher_assignments WHERE section_id = $1`,
      [sectionA],
    );
    expect(n!.n).toBe("0");
  });
});
