// Gradesheet workflow (11.1–11.3; D40): teacher → principal → release; T7, T23.
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

async function sheet(status: string, subject: string) {
  const [g] = await adminSql<{ id: string }>(
    `SELECT g.id FROM gradesheets g JOIN subjects s ON s.id = g.subject_id WHERE g.status::text = $1 AND s.code = $2 ORDER BY g.created_at LIMIT 1`,
    [status, subject],
  );
  return g!.id;
}

describe("gradesheet workflow (D40: no examination officer)", () => {
  it("teacher sends a draft to the principal; principal sends back with a reason; teacher sends again; principal releases", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    const principal = await signIn(PHONES.principal);
    const id = await sheet("draft", "MATH");
    expect((await teacher.post(`/gradesheets/${id}/submit`)).body.status).toBe("submitted");
    const back = await principal.post(`/gradesheets/${id}/return`, {
      reason: "Please check Test 2 for Mercy.",
    });
    expect(back.body.status).toBe("returned");
    const view = await teacher.get(`/gradesheets/${id}`);
    expect(view.body.returnReason).toContain("Test 2");
    expect(view.body.canEdit).toBe(true);
    expect((await teacher.post(`/gradesheets/${id}/submit`)).body.status).toBe("submitted");
    const rel = await principal.post(`/gradesheets/${id}/release`, {});
    expect(rel.status).toBe(200);
    expect(rel.body.status).toBe("released");
    const results = await adminSql(
      `SELECT * FROM student_results r JOIN gradesheets g ON g.period_id = r.scope_id AND g.subject_id = r.subject_id
       WHERE g.id = $1 AND r.student_id IN (SELECT s.student_id FROM assessment_scores s JOIN assessments a ON a.id = s.assessment_id WHERE a.gradesheet_id = g.id)`,
      [id],
    );
    expect(results.length).toBe(12);
  });
  it("released grades cannot be changed through the API or the database (T7)", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    const id = await sheet("released", "MATH");
    const res = await teacher.put(`/gradesheets/${id}/scores`, { version: 0, cells: [] });
    expect(res.status).toBe(409);
    await expect(
      adminSql(
        `UPDATE assessment_scores SET score = 1 WHERE assessment_id IN (SELECT id FROM assessments WHERE gradesheet_id = $1)`,
        [id],
      ),
    ).rejects.toThrow(/INVALID_STATE/);
  });
  it("the person who entered grades cannot release them (T23, SOD-02)", async () => {
    const principal = await signIn(PHONES.principal);
    const me = await principal.get("/auth/me");
    const id = await sheet("submitted", "ENG");
    await adminSql("UPDATE gradesheets SET teacher_user_id = $1 WHERE id = $2", [me.body.user.id, id]);
    const res = await principal.post(`/gradesheets/${id}/release`, {});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("SELF_RELEASE");
  });
  it("a gradesheet with empty boxes cannot be sent (RES-03)", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    const [p3] = await adminSql<{ id: string }>(
      "SELECT id FROM marking_periods WHERE name = 'Period 3' AND school_id = (SELECT id FROM schools WHERE code='SHA')",
    );
    const [sec] = await adminSql<{ id: string }>(
      `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id WHERE c.name = 'Grade 7' AND s.name = 'A'`,
    );
    const [subj] = await adminSql<{ id: string }>(
      "SELECT id FROM subjects WHERE code = 'MATH' AND school_id = (SELECT id FROM schools WHERE code='SHA')",
    );
    const created = await teacher.post("/gradesheets", {
      sectionId: sec!.id,
      subjectId: subj!.id,
      type: "period",
      periodId: p3!.id,
    });
    expect(created.status).toBe(201);
    const res = await teacher.post(`/gradesheets/${created.body.id}/submit`);
    expect(res.body.error.code).toBe("CATEGORY_EMPTY");
  });
});
