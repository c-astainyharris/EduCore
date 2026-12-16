// Changing student details, parents, and a student's place in the school (STU-07..12, D56, D57).
import { afterAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

const sectionOf = async (className: string, section = "A") =>
  (
    await adminSql<{ id: string }>(
      `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id JOIN schools sc ON sc.id = c.school_id
       WHERE sc.code = 'SHA' AND c.name = $1 AND s.name = $2`,
      [className, section],
    )
  )[0]!.id;

const made: string[] = [];
// Students made here must not sit in classes other test files count (gradesheets, bulk bills).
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

const randomPhone = () => `+23188${String(Math.floor(Math.random() * 1e7)).padStart(7, "0")}`;

/** A new student made through admission, so other tests' seeded students are not touched. */
async function newStudent(className = "Grade 7", opts: { startedEarly?: boolean } = {}) {
  const r = await signIn(PHONES.registrarFinance);
  const first = `Test${Math.random().toString(36).slice(2, 7)}`;
  const classId = (
    await adminSql<{ class_id: string }>(`SELECT class_id FROM sections WHERE id = $1`, [
      await sectionOf(className),
    ])
  )[0]!.class_id;
  const parentPhone = randomPhone();
  const adm = await r.post("/admissions", {
    firstName: first,
    lastName: "Kollie",
    dateOfBirth: "2014-03-02",
    sex: "female",
    appliedClassId: classId,
    guardians: [{ fullName: "Mary Kollie", relationship: "Mother", phone: parentPhone }],
  });
  expect(adm.status).toBe(201);
  const ok = await r.post(`/admissions/${adm.body.id}/approve`, {
    sectionId: await sectionOf(className),
    notDuplicateConfirmed: true,
  });
  expect(ok.status).toBe(200);
  const id = ok.body.studentId as string;
  made.push(id);
  if (opts.startedEarly)
    await adminSql(`UPDATE enrollments SET starts_on = '2026-09-07' WHERE student_id = $1`, [id]);
  const profile = await r.get(`/students/${id}`);
  return {
    r,
    id,
    first,
    parentPhone,
    admissionNumber: ok.body.admissionNumber as string,
    profile: profile.body,
  };
}

const lastAudit = async (action: string, targetId: string) =>
  (
    await adminSql<{ reason: string | null; diff: Record<string, Record<string, unknown>> }>(
      `SELECT reason, diff FROM audit_logs WHERE action = $1 AND target_id = $2 ORDER BY created_at DESC LIMIT 1`,
      [action, targetId],
    )
  )[0];

describe("changing student details (STU-09)", () => {
  it("changes nationality without a reason, but a legal name only with one, audited before and after", async () => {
    const { r, id } = await newStudent();
    expect((await r.patch(`/students/${id}`, { nationality: "Liberian" })).body.changed).toEqual([
      "nationality",
    ]);
    const noReason = await r.patch(`/students/${id}`, { lastName: "Kpoto" });
    expect(noReason.status).toBe(400);
    expect(noReason.body.error.fields.reason).toBeTruthy();
    const withReason = await r.patch(`/students/${id}`, {
      lastName: "Kpoto",
      reason: "Birth certificate shows Kpoto",
    });
    expect(withReason.status).toBe(200);
    const log = await lastAudit("student.update", id);
    expect(log!.reason).toBe("Birth certificate shows Kpoto");
    expect(log!.diff.before!.lastName).toBe("Kollie");
    expect(log!.diff.after!.lastName).toBe("Kpoto");
    expect((await r.get(`/students/${id}`)).body.lastName).toBe("Kpoto");
  });
  it("refuses a birth date after today, and a teacher cannot change details", async () => {
    const { r, id } = await newStudent();
    expect(
      (await r.patch(`/students/${id}`, { dateOfBirth: "2030-01-01", reason: "Typed wrongly on the form" }))
        .status,
    ).toBe(400);
    const t = await signIn(PHONES.teacherMath);
    expect((await t.patch(`/students/${id}`, { nationality: "Ghanaian" })).status).toBe(403);
  });
});

describe("parents (STU-07, STU-08)", () => {
  it("adds a parent unconfirmed; the same phone twice is refused; a known phone reuses that parent", async () => {
    const { r, id } = await newStudent();
    const phone = randomPhone();
    const add = await r.post(`/students/${id}/guardians`, {
      fullName: "James Kollie",
      relationship: "Father",
      phone: `0${phone.slice(4)}`,
      reason: "Father came in with the mother",
    });
    expect(add.status).toBe(201);
    expect(add.body.reusedParent).toBe(false);
    const again = await r.post(`/students/${id}/guardians`, {
      fullName: "J. Kollie",
      relationship: "Father",
      phone: `0${phone.slice(4)}`,
      reason: "Added twice by mistake here",
    });
    expect(again.status).toBe(409);
    const parents = (await r.get(`/students/${id}`)).body.parents as { linkId: string; verified: boolean }[];
    expect(parents.find((p) => p.linkId === add.body.linkId)!.verified).toBe(false);

    // A second student with the same father: one parent record, the name kept as it was.
    const other = await newStudent();
    const sibling = await r.post(`/students/${other.id}/guardians`, {
      fullName: "Jimmy K",
      relationship: "Father",
      phone: `0${phone.slice(4)}`,
      reason: "Same father as the sister",
    });
    expect(sibling.body.reusedParent).toBe(true);
    expect(sibling.body.guardianId).toBe(add.body.guardianId);
    expect(sibling.body.name).toBe("James Kollie");
  });

  it("a new phone needs a reason, changes it for every child, and refuses a number another parent has", async () => {
    const { r, profile, parentPhone } = await newStudent();
    const g = profile.parents[0].guardianId as string;
    const fresh = randomPhone();
    expect((await r.patch(`/guardians/${g}`, { phone: `0${fresh.slice(4)}` })).status).toBe(400);
    const ok = await r.patch(`/guardians/${g}`, {
      phone: `0${fresh.slice(4)}`,
      reason: "Old phone was stolen",
    });
    expect(ok.status).toBe(200);
    expect(ok.body.signInUnchanged).toBe(false);
    const log = await lastAudit("guardian.update", g);
    expect(log!.diff.before!.phone).toBe(parentPhone);
    expect(log!.diff.after!.phone).toBe(fresh);
    const taken = await r.patch(`/guardians/${g}`, {
      phone: "0770 000 050",
      reason: "Testing a number in use",
    });
    expect(taken.status).toBe(409);
  });

  it("for a parent with an account, only the message number changes, never the sign-in number (D57)", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const [g] = await adminSql<{ id: string; phone: string; user_id: string }>(
      `SELECT g.id, g.phone, g.user_id FROM guardians g JOIN users u ON u.id = g.user_id WHERE u.phone = $1 LIMIT 1`,
      [PHONES.parent],
    );
    const fresh = randomPhone();
    try {
      const res = await r.patch(`/guardians/${g!.id}`, {
        phone: `0${fresh.slice(4)}`,
        reason: "Parent has a new SIM card",
      });
      expect(res.status).toBe(200);
      expect(res.body.signInUnchanged).toBe(true);
      const [u] = await adminSql<{ phone: string }>(`SELECT phone FROM users WHERE id = $1`, [g!.user_id]);
      expect(u!.phone).toBe(PHONES.parent);
    } finally {
      await adminSql(`UPDATE guardians SET phone = $1 WHERE id = $2`, [g!.phone, g!.id]);
    }
  });

  it("removing the main contact keeps history and makes the other parent the main contact", async () => {
    const { r, id } = await newStudent();
    const add = await r.post(`/students/${id}/guardians`, {
      fullName: "Paul Kollie",
      relationship: "Uncle",
      phone: randomPhone(),
      reason: "Uncle pays the fees now",
    });
    const before = (await r.get(`/students/${id}`)).body.parents as { linkId: string; isPrimary: boolean }[];
    const main = before.find((p) => p.isPrimary)!;
    expect((await r.post(`/guardian-links/${main.linkId}/revoke`, { reason: "short" })).status).toBe(400);
    const gone = await r.post(`/guardian-links/${main.linkId}/revoke`, {
      reason: "Mother moved to Ganta, not caring",
    });
    expect(gone.status).toBe(200);
    expect(gone.body.newPrimary).toBe(add.body.linkId);
    const after = (await r.get(`/students/${id}`)).body.parents as { linkId: string; isPrimary: boolean }[];
    expect(after).toHaveLength(1);
    expect(after[0]!.isPrimary).toBe(true);
    const [row] = await adminSql<{ revoked_at: Date | null }>(
      `SELECT revoked_at FROM student_guardians WHERE id = $1`,
      [main.linkId],
    );
    expect(row!.revoked_at).not.toBeNull();
  });
});

describe("moving a student (STU-10, D56)", () => {
  it("on the start day it corrects the placement; later it closes one row and opens another", async () => {
    const same = await newStudent();
    const fix = await same.r.post(`/enrollments/${same.profile.enrollmentId}/move`, {
      sectionId: await sectionOf("Grade 7", "B"),
    });
    expect(fix.status).toBe(200);
    expect(fix.body.correction).toBe(true);

    const { r, id, profile } = await newStudent("Grade 7", { startedEarly: true });
    const move = await r.post(`/enrollments/${profile.enrollmentId}/move`, {
      sectionId: await sectionOf("Grade 7", "B"),
      on: "2026-12-01",
    });
    expect(move.status).toBe(200);
    expect(move.body.correction).toBe(false);
    const p = (await r.get(`/students/${id}`)).body;
    expect(p.classLabel).toBe("Grade 7B");
    expect(p.history).toHaveLength(2);
    const old = p.history.find((h: { status: string }) => h.status === "completed");
    expect(old.endsOn).toBe("2026-11-30");
    expect(old.endReason).toBe("moved");
  });
  it("another class needs a reason; a date after today is refused", async () => {
    const { r, profile } = await newStudent("Grade 7", { startedEarly: true });
    const to8 = await sectionOf("Grade 8");
    expect(
      (await r.post(`/enrollments/${profile.enrollmentId}/move`, { sectionId: to8, on: "2026-12-01" }))
        .status,
    ).toBe(400);
    expect(
      (
        await r.post(`/enrollments/${profile.enrollmentId}/move`, {
          sectionId: await sectionOf("Grade 7", "B"),
          on: "2027-01-10",
        })
      ).status,
    ).toBe(400);
    const ok = await r.post(`/enrollments/${profile.enrollmentId}/move`, {
      sectionId: to8,
      on: "2026-12-01",
      reason: "Placement test showed Grade 8 level",
    });
    expect(ok.status).toBe(200);
    expect(ok.body.otherClass).toBe(true);
  });
});

describe("leaving and coming back (STU-11, STU-12)", () => {
  it("withdrawn: leaves active lists, rolls and bulk bills; found with 'all'; comes back with the same number", async () => {
    const { r, id, first, profile, admissionNumber } = await newStudent("Grade 7", { startedEarly: true });
    const end = await r.post(`/enrollments/${profile.enrollmentId}/end`, {
      kind: "withdrawn",
      on: "2026-12-10",
      reason: "Family moved to the countryside",
    });
    expect(end.status).toBe(200);
    expect(end.body.owed).toEqual({ USD: 0, LRD: 0 });
    const p = (await r.get(`/students/${id}`)).body;
    expect(p.status).toBe("withdrawn");
    expect(p.leftOn).toBe("2026-12-10");
    expect(p.enrollmentId).toBeNull();
    expect((await r.get(`/students?q=${first}`)).body.data).toHaveLength(0);
    expect((await r.get(`/students?q=${first}&who=all`)).body.data).toHaveLength(1);
    const [roll] = await adminSql<{ n: string }>(
      `SELECT count(*) AS n FROM enrollments WHERE student_id = $1 AND status = 'active'`,
      [id],
    );
    expect(roll!.n).toBe("0");

    const tooEarly = await r.post(`/students/${id}/enrollments`, {
      sectionId: await sectionOf("Grade 7"),
      startsOn: "2026-12-10",
    });
    expect(tooEarly.status).toBe(400);
    const back = await r.post(`/students/${id}/enrollments`, { sectionId: await sectionOf("Grade 7") });
    expect(back.status).toBe(201);
    expect(back.body.readmitted).toBe(true);
    const again = (await r.get(`/students/${id}`)).body;
    expect(again.status).toBe("active");
    expect(again.admissionNumber).toBe(admissionNumber);
    expect(again.history).toHaveLength(2);
    expect(
      (await r.post(`/students/${id}/enrollments`, { sectionId: await sectionOf("Grade 7") })).status,
    ).toBe(409);
  });
  it("a transfer records where the student went", async () => {
    const { r, id, profile } = await newStudent("Grade 7", { startedEarly: true });
    const end = await r.post(`/enrollments/${profile.enrollmentId}/end`, {
      kind: "transferred",
      on: "2026-12-11",
      reason: "Parents asked for a transfer letter",
      destinationSchool: "St. Teresa's Convent",
    });
    expect(end.status).toBe(200);
    const [t] = await adminSql<{ destination_school: string; left_on: Date }>(
      `SELECT destination_school, left_on FROM student_transfers_out WHERE student_id = $1`,
      [id],
    );
    expect(t!.destination_school).toBe("St. Teresa's Convent");
  });
  it("graduating needs a graduating class; nobody returns after graduating; teachers cannot end enrollments", async () => {
    const { r, id, profile } = await newStudent("Grade 7", { startedEarly: true });
    const t = await signIn(PHONES.teacherMath);
    const leave = { kind: "graduated", on: "2026-12-11", reason: "Finished all classes here" };
    expect((await t.post(`/enrollments/${profile.enrollmentId}/end`, leave)).status).toBe(403);
    expect((await r.post(`/enrollments/${profile.enrollmentId}/end`, leave)).status).toBe(409);

    const g12 = await newStudent("Grade 12", { startedEarly: true });
    expect((await r.post(`/enrollments/${g12.profile.enrollmentId}/end`, leave)).status).toBe(200);
    expect(
      (await r.post(`/students/${g12.id}/enrollments`, { sectionId: await sectionOf("Grade 12") })).status,
    ).toBe(409);
    expect(id).toBeTruthy();
  });
});
