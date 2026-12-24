// Applications and student documents (STU-02, STU-03, STU-05): the draft →
// submitted → approved flow with incomplete and rejected branches, duplicate
// checks, and kept documents with signed download links.
import { afterAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, schoolId, signIn, type Session } from "./helpers.js";

const sectionOf = async (className: string, section = "A") =>
  (
    await adminSql<{ id: string }>(
      `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id JOIN schools sc ON sc.id = c.school_id
       WHERE sc.code = 'SHA' AND c.name = $1 AND s.name = $2`,
      [className, section],
    )
  )[0]!.id;

const classOf = async (className: string) =>
  (
    await adminSql<{ id: string }>(
      `SELECT c.id FROM classes c JOIN schools sc ON sc.id = c.school_id
       WHERE sc.code = 'SHA' AND c.name = $1`,
      [className],
    )
  )[0]!.id;

const randomPhone = () => `+23188${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;
const made: string[] = [];

// Students made here must not sit in classes other test files count.
afterAll(async () => {
  await adminSql(
    `UPDATE enrollments SET status = 'withdrawn', ends_on = starts_on, end_reason = 'test' WHERE student_id = ANY($1::uuid[]) AND status = 'active'`,
    [made],
  );
  await adminSql(
    `UPDATE students SET status = 'withdrawn', left_on = '2026-12-14' WHERE id = ANY($1::uuid[]) AND status = 'active'`,
    [made],
  );
});

const applicant = (over: Record<string, unknown> = {}) => ({
  firstName: "Isatu",
  lastName: "Doe",
  dateOfBirth: "2015-04-11",
  sex: "female" as const,
  appliedClassId: "",
  guardians: [{ fullName: "Mary Doe", relationship: "Mother", phone: randomPhone() }],
  ...over,
});

async function apply(r: Session, className = "Grade 7") {
  return r.post("/admissions", applicant({ appliedClassId: await classOf(className) }));
}

describe("applications (STU-02)", () => {
  it("lists applications by status and moves them through incomplete and rejected", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const created = await apply(r);
    expect(created.status).toBe(201);
    const id = created.body.id as string;

    const list = await r.get("/admissions?status=submitted");
    expect(list.body.data.some((a: { id: string }) => a.id === id)).toBe(true);

    // Back for more information, then fixed and sent again.
    const noReason = await r.post(`/admissions/${id}/mark-incomplete`, {});
    expect(noReason.status).toBe(400);
    const incomplete = await r.post(`/admissions/${id}/mark-incomplete`, {
      reason: "Birth certificate is missing",
    });
    expect(incomplete.status).toBe(200);
    const listed = await r.get("/admissions?status=incomplete");
    const row = listed.body.data.find((a: { id: string }) => a.id === id);
    expect(row.reason).toBe("Birth certificate is missing");

    // Cannot be approved while incomplete; resubmit puts it back in the queue.
    const early = await r.post(`/admissions/${id}/approve`, {
      sectionId: await sectionOf("Grade 7"),
    });
    expect(early.status).toBe(409);
    const resubmit = await r.post(`/admissions/${id}/submit`);
    expect(resubmit.status).toBe(200);

    // Rejected with a reason is final for edits and status changes.
    const rejected = await r.post(`/admissions/${id}/reject`, { reason: "Class is full" });
    expect(rejected.status).toBe(200);
    const again = await r.post(`/admissions/${id}/submit`);
    expect(again.status).toBe(409);
    const edit = await r.patch(`/admissions/${id}`, applicant({ appliedClassId: await classOf("Grade 7") }));
    expect(edit.status).toBe(409);
  });

  it("edits an open application and approves it into a student", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const created = await apply(r);
    const id = created.body.id as string;

    const edit = await r.patch(`/admissions/${id}`, {
      ...applicant({ appliedClassId: await classOf("Grade 7") }),
      firstName: "Kadiatu",
      middleName: "F.",
    });
    expect(edit.status).toBe(200);

    const ok = await r.post(`/admissions/${id}/approve`, {
      sectionId: await sectionOf("Grade 7"),
      notDuplicateConfirmed: true,
    });
    expect(ok.status).toBe(200);
    made.push(ok.body.studentId as string);
    const student = await r.get(`/students/${ok.body.studentId}`);
    expect(student.body.firstName).toBe("Kadiatu");
    expect(student.body.middleName).toBe("F.");
  });

  it("a draft application waits for submit", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const sid = await schoolId("SHA");
    const classId = await classOf("Grade 7");
    const id = "00000000-0000-7000-8000-00000000a001";
    await adminSql(
      `INSERT INTO admissions (id, school_id, applicant, applied_class_id, status)
       VALUES ($1, $2, $3::jsonb, $4, 'draft')`,
      [
        id,
        sid,
        JSON.stringify({
          firstName: "Draft",
          lastName: "Child",
          dateOfBirth: "2016-01-01",
          sex: "male",
          guardians: [{ fullName: "Pat Parent", relationship: "Father", phone: randomPhone() }],
        }),
        classId,
      ],
    );
    // A draft cannot be approved or rejected as incomplete; submit opens it.
    const earlyApprove = await r.post(`/admissions/${id}/approve`, { sectionId: await sectionOf("Grade 7") });
    expect(earlyApprove.status).toBe(409);
    const submit = await r.post(`/admissions/${id}/submit`);
    expect(submit.status).toBe(200);
    const list = await r.get("/admissions?status=submitted");
    expect(list.body.data.some((a: { id: string }) => a.id === id)).toBe(true);
  });

  it("teachers cannot touch applications", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    const res = await teacher.get("/admissions");
    expect(res.status).toBe(403);
  });
});

describe("likely duplicates (STU-03)", () => {
  it("flags a second application that matches an enrolled student", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const phone = randomPhone();
    // First child, approved into Grade 7.
    const first = await r.post("/admissions", {
      ...applicant({ appliedClassId: await classOf("Grade 7"), guardians: [{ fullName: "Ama Serwa", relationship: "Mother", phone }] }),
    });
    const ok = await r.post(`/admissions/${first.body.id}/approve`, {
      sectionId: await sectionOf("Grade 7"),
      notDuplicateConfirmed: true,
    });
    made.push(ok.body.studentId as string);

    // A sibling with the same name and birth date under the same phone is a likely duplicate.
    const second = await r.post("/admissions", {
      ...applicant({ appliedClassId: await classOf("Grade 7"), guardians: [{ fullName: "Ama Serwa", relationship: "Mother", phone }] }),
    });
    expect(second.status).toBe(201);
    expect(second.body.possibleDuplicates.map((d: { studentId: string }) => d.studentId)).toContain(
      ok.body.studentId,
    );

    // The student's duplicates endpoint shows the same answer once both exist.
    // (The second application is still only an application, so the endpoint shows nothing yet —
    // approve it to see the pair.)
    const dup = await r.get(`/students/${ok.body.studentId}/duplicates`);
    expect(dup.status).toBe(200);
    expect(dup.body.data).toEqual([]);

    const ok2 = await r.post(`/admissions/${second.body.id}/approve`, {
      sectionId: await sectionOf("Grade 7"),
      notDuplicateConfirmed: true,
    });
    expect(ok2.status).toBe(200);
    made.push(ok2.body.studentId as string);
    const dup2 = await r.get(`/students/${ok.body.studentId}/duplicates`);
    expect(dup2.body.data.map((d: { studentId: string }) => d.studentId)).toContain(ok2.body.studentId);
  });
});

const PDF_B64 = Buffer.from("%PDF-1.4\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF").toString("base64");

describe("student documents (STU-05)", () => {
  it("keeps a PDF, lists it and hands out a signed link", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const studentId = made[0]!;
    const up = await r.post(`/students/${studentId}/documents`, {
      type: "Birth certificate",
      data: PDF_B64,
    });
    expect(up.status).toBe(201);

    const list = await r.get(`/students/${studentId}/documents`);
    expect(list.body.data).toHaveLength(1);
    expect(list.body.data[0].type).toBe("Birth certificate");

    const dl = await r.get(`/students/${studentId}/documents/${up.body.id}/download`);
    expect(dl.status).toBe(200);
    expect(dl.body.ready).toBe(true);
    expect(dl.body.url).toContain("/files/local/");
  });

  it("refuses files that are not PDF or JPEG", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const studentId = made[0]!;
    const text = await r.post(`/students/${studentId}/documents`, {
      type: "Note",
      data: Buffer.from("this is not a pdf or photo").toString("base64"),
    });
    expect(text.status).toBe(400);
  });

  it("teachers and billing staff cannot upload or read documents", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    const up = await teacher.post(`/students/${made[0]!}/documents`, {
      type: "Birth certificate",
      data: PDF_B64,
    });
    expect(up.status).toBe(403);

    const finance = await signIn(PHONES.finance);
    const list = await finance.get(`/students/${made[0]!}/documents`);
    expect(list.status).toBe(403);
  });
});
