// Results extras (11.5, 11.7, RES-06/07/10/11): rating sheets, corrections after release,
// old-school marks and the transcript.
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

const SHA = `(SELECT id FROM schools WHERE code = 'SHA')`;

async function k1Ids() {
  const [sec] = await adminSql<{ id: string }>(
    `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id
     WHERE c.name = 'K1' AND s.school_id = ${SHA} LIMIT 1`,
  );
  const [subj] = await adminSql<{ id: string }>(
    `SELECT id FROM subjects WHERE code = 'LANG' AND kind = 'skill_area' AND school_id = ${SHA}`,
  );
  const [per] = await adminSql<{ id: string }>(
    `SELECT id FROM marking_periods WHERE name = 'Period 1' AND school_id = ${SHA} ORDER BY sequence LIMIT 1`,
  );
  return { sectionId: sec!.id, subjectId: subj!.id, periodId: per!.id };
}

async function releasedMathSheet() {
  const [g] = await adminSql<{ id: string }>(
    `SELECT g.id FROM gradesheets g JOIN subjects s ON s.id = g.subject_id
     WHERE g.status::text = 'released' AND s.code = 'MATH' AND g.type = 'period'
     ORDER BY g.created_at LIMIT 1`,
  );
  return g!.id;
}

describe("rating gradesheets (RES-10)", () => {
  it("teacher enters ratings, sends, principal releases; bad codes and stale versions refused", async () => {
    const teacher = await signIn(PHONES.teacherNursery);
    const principal = await signIn(PHONES.principal);
    const { sectionId, subjectId, periodId } = await k1Ids();
    const created = await teacher.post("/gradesheets", {
      sectionId,
      subjectId,
      type: "rating",
      periodId,
    });
    expect(created.status).toBe(201);
    const id = created.body.id as string;

    const view = await teacher.get(`/gradesheets/${id}`);
    expect(view.body.type).toBe("rating");
    expect(view.body.ratingItems.length).toBe(2); // LANG: letters + speaks
    expect(view.body.ratingScale.map((w: { code: string }) => w.code)).toEqual(["CD", "L", "NY"]);
    const students = view.body.students as { id: string }[];
    expect(students.length).toBeGreaterThan(0);

    const cells = view.body.ratingItems.flatMap((it: { key: string }) =>
      students.map((st, i) => ({
        studentId: st.id,
        itemKey: it.key,
        ratingCode: i % 3 === 0 ? "L" : "CD",
      })),
    );
    const bad = await teacher.put(`/gradesheets/${id}/ratings`, {
      version: view.body.version,
      cells: [{ studentId: students[0]!.id, itemKey: "letters", ratingCode: "A+" }],
    });
    expect(bad.status).toBe(400);
    const stale = await teacher.put(`/gradesheets/${id}/ratings`, {
      version: view.body.version + 9,
      cells,
    });
    expect(stale.status).toBe(409);

    const saved = await teacher.put(`/gradesheets/${id}/ratings`, {
      version: view.body.version,
      cells,
    });
    expect(saved.status).toBe(200);
    expect((await teacher.post(`/gradesheets/${id}/submit`)).body.status).toBe("submitted");
    const rel = await principal.post(`/gradesheets/${id}/release`, {});
    expect(rel.status).toBe(200);
    const count = await adminSql<{ n: bigint }>(
      `SELECT count(*) AS n FROM gradesheet_ratings WHERE gradesheet_id = $1`,
      [id],
    );
    expect(Number(count[0]!.n)).toBe(cells.length);
  });
});

describe("corrections after release (RES-06, SOD-01)", () => {
  it("request → approve updates the frozen score and results; reject leaves grades; self-approval refused", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    const principal = await signIn(PHONES.principal);
    const id = await releasedMathSheet();
    const view = await teacher.get(`/gradesheets/${id}`);
    const a = view.body.assessments[0];
    const st = view.body.students[0];
    const cell = view.body.cells.find(
      (c: { assessmentId: string; studentId: string }) => c.assessmentId === a.id && c.studentId === st.id,
    );
    const orig = cell.score as number;
    const bumped = Math.min(a.maxScore, orig + 1);

    // The teacher asks; the frozen score cannot move yet.
    const req = await teacher.post(`/gradesheets/${id}/corrections`, {
      reason: "Marked test wrong; the script says otherwise.",
      cells: [{ assessmentId: a.id, studentId: st.id, score: bumped }],
    });
    expect(req.status).toBe(201);
    const cid = req.body.id as string;
    const stillFrozen = await teacher.put(`/gradesheets/${id}/scores`, {
      version: view.body.version,
      cells: [],
    });
    expect(stillFrozen.status).toBe(409);

    // A second open request on the same sheet is refused.
    const dup = await teacher.post(`/gradesheets/${id}/corrections`, {
      reason: "Another change while one waits.",
      cells: [{ assessmentId: a.id, studentId: st.id, score: bumped }],
    });
    expect(dup.status).toBe(409);

    const pending = await principal.get(`/gradesheets/${id}/corrections`);
    expect(pending.body.data.map((c: { id: string }) => c.id)).toContain(cid);

    // Self-approval is refused while another approver exists is not the case — mode is off.
    const selfReq = await principal.post(`/gradesheets/${id}/corrections`, {
      reason: "Principal asks for a change too.",
      cells: [{ assessmentId: a.id, studentId: st.id, score: bumped }],
    });
    // The first request is still open, so this is refused as duplicate before self-approval.
    expect(selfReq.status).toBe(409);

    const ok = await principal.post(`/corrections/${cid}/approve`, {});
    expect(ok.status).toBe(200);
    expect(ok.body.selfApproved).toBe(false);
    const [score] = await adminSql<{ score: string }>(
      `SELECT score::text FROM assessment_scores WHERE assessment_id = $1 AND student_id = $2`,
      [a.id, st.id],
    );
    expect(Number(score!.score)).toBe(bumped);

    // Restore the original mark through a second approved correction.
    const back = await teacher.post(`/gradesheets/${id}/corrections`, {
      reason: "Undo the trial change from the audit test.",
      cells: [{ assessmentId: a.id, studentId: st.id, score: orig }],
    });
    expect(back.status).toBe(201);
    await principal.post(`/corrections/${back.body.id}/approve`, {});
    const [restored] = await adminSql<{ score: string }>(
      `SELECT score::text FROM assessment_scores WHERE assessment_id = $1 AND student_id = $2`,
      [a.id, st.id],
    );
    expect(Number(restored!.score)).toBe(orig);

    // Reject path: request then say no; the grade stays.
    const rej = await teacher.post(`/gradesheets/${id}/corrections`, {
      reason: "Please raise this mark for the term.",
      cells: [{ assessmentId: a.id, studentId: st.id, score: bumped }],
    });
    expect(rej.status).toBe(201);
    const no = await principal.post(`/corrections/${rej.body.id}/reject`, {
      reason: "The mark stands; the script was checked twice.",
    });
    expect(no.body.status).toBe("rejected");
    const [after] = await adminSql<{ score: string }>(
      `SELECT score::text FROM assessment_scores WHERE assessment_id = $1 AND student_id = $2`,
      [a.id, st.id],
    );
    expect(Number(after!.score)).toBe(orig);
  });

  it("the requester cannot approve their own correction", async () => {
    const principal = await signIn(PHONES.principal);
    const id = await releasedMathSheet();
    const view = await principal.get(`/gradesheets/${id}`);
    const a = view.body.assessments[0];
    const st = view.body.students[0];
    const cell = view.body.cells.find(
      (c: { assessmentId: string; studentId: string }) => c.assessmentId === a.id && c.studentId === st.id,
    );
    const req = await principal.post(`/gradesheets/${id}/corrections`, {
      reason: "Principal requests one small fix.",
      cells: [{ assessmentId: a.id, studentId: st.id, score: cell.score }],
    });
    expect(req.status).toBe(201);
    const res = await principal.post(`/corrections/${req.body.id}/approve`, {});
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe("SELF_APPROVAL");
    await principal.post(`/corrections/${req.body.id}/reject`, {
      reason: "Cleaning up the self-approval check.",
    });
  });
});

describe("transfer grades from the old school (RES-11)", () => {
  it("staff enter marks, another approver approves; duplicates and permissions checked", async () => {
    const registrar = await signIn(PHONES.registrarFinance);
    const principal = await signIn(PHONES.principal);
    const teacher = await signIn(PHONES.teacherMath);
    // A Grade 10 student and a late period with no results yet.
    const [st] = await adminSql<{ id: string }>(
      `SELECT s.id FROM students s JOIN enrollments e ON e.student_id = s.id
       JOIN sections sec ON sec.id = e.section_id JOIN classes c ON c.id = sec.class_id
       WHERE c.name = 'Grade 10' AND e.status = 'active' AND s.school_id = ${SHA} LIMIT 1`,
    );
    const [per] = await adminSql<{ id: string; semester_id: string }>(
      `SELECT id, semester_id FROM marking_periods WHERE school_id = ${SHA}
       ORDER BY sequence DESC LIMIT 1`,
    );
    const sem = await adminSql<{ id: string; year_id: string }>(
      `SELECT id, year_id FROM semesters WHERE id = $1`,
      [per!.semester_id],
    );
    const [subj] = await adminSql<{ id: string }>(
      `SELECT cs.subject_id AS id FROM class_subjects cs
       JOIN sections sec ON sec.class_id = cs.class_id
       JOIN enrollments e ON e.section_id = sec.id AND e.student_id = $1
       JOIN subjects su ON su.id = cs.subject_id
       WHERE su.kind = 'subject' LIMIT 1`,
      [st!.id],
    );

    const denied = await teacher.post(`/students/${st!.id}/transfer-grades`, {
      sourceSchool: "Old Academy",
      entries: [{ subjectId: subj!.id, scope: "period", scopeId: per!.id, value: 80 }],
    });
    expect(denied.status).toBe(403);

    const created = await registrar.post(`/students/${st!.id}/transfer-grades`, {
      sourceSchool: "Old Academy",
      entries: [
        { subjectId: subj!.id, scope: "period", scopeId: per!.id, value: 85 },
        { subjectId: subj!.id, scope: "exam", scopeId: sem[0]!.id, value: 88 },
      ],
    });
    expect(created.status).toBe(201);
    const ids = created.body.ids as string[];

    const dup = await registrar.post(`/students/${st!.id}/transfer-grades`, {
      sourceSchool: "Old Academy",
      entries: [{ subjectId: subj!.id, scope: "period", scopeId: per!.id, value: 90 }],
    });
    expect(dup.status).toBe(409);

    // Approve the period mark: it lands in student_results as a transfer.
    const ap = await principal.post(`/transfer-grades/${ids[0]}/approve`, {});
    expect(ap.status).toBe(200);
    const [res] = await adminSql<{ source: string; value: string; display: number }>(
      `SELECT source, value::text, display FROM student_results
       WHERE student_id = $1 AND subject_id = $2 AND scope = 'period' AND scope_id = $3`,
      [st!.id, subj!.id, per!.id],
    );
    expect(res!.source).toBe("transfer");
    expect(Number(res!.value)).toBe(85);

    // The exam mark waits; approving it refreshes semester results without a direct row.
    const ap2 = await principal.post(`/transfer-grades/${ids[1]}/approve`, {});
    expect(ap2.status).toBe(200);

    const list = await registrar.get(`/students/${st!.id}/transfer-grades`);
    expect(
      list.body.data
        .filter((r: { id: string }) => ids.includes(r.id))
        .every((r: { status: string }) => r.status === "approved"),
    ).toBe(true);

    // Self-approval refused: the principal enters a mark and cannot approve it alone.
    const [per2] = await adminSql<{ id: string }>(
      `SELECT id FROM marking_periods WHERE school_id = ${SHA} AND id <> $1
       ORDER BY sequence DESC LIMIT 1`,
      [per!.id],
    );
    const own = await principal.post(`/students/${st!.id}/transfer-grades`, {
      sourceSchool: "Another School",
      entries: [{ subjectId: subj!.id, scope: "period", scopeId: per2!.id, value: 70 }],
    });
    expect(own.status).toBe(201);
    const self = await principal.post(`/transfer-grades/${own.body.ids[0]}/approve`, {});
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe("SELF_APPROVAL");
    await adminSql(`DELETE FROM transfer_grades WHERE id = $1`, [own.body.ids[0]]);
  });
});

describe("transcript (RES-07)", () => {
  it("school-wide staff get the recorded years; teachers cannot", async () => {
    const principal = await signIn(PHONES.principal);
    const teacher = await signIn(PHONES.teacherMath);
    const [st] = await adminSql<{ id: string }>(
      `SELECT s.id FROM students s JOIN enrollments e ON e.student_id = s.id
       JOIN sections sec ON sec.id = e.section_id JOIN classes c ON c.id = sec.class_id
       WHERE c.name = 'Grade 7' AND e.status = 'active' AND s.school_id = ${SHA} LIMIT 1`,
    );
    expect((await teacher.get(`/students/${st!.id}/transcript`)).status).toBe(403);
    const res = await principal.get(`/students/${st!.id}/transcript`);
    expect(res.status).toBe(200);
    expect(res.body.reference).toContain("-TR-");
    expect(res.body.years.length).toBeGreaterThan(0);
    expect(res.body.years[0].subjects.length).toBeGreaterThan(0);
  });
});
