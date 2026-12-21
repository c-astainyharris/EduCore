// Calendar management (SCH-05, SCH-07, SCH-09): semesters, marking periods, days off,
// grading schemes, setup checklist.
import { beforeAll, describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

let yearId = "";
let semesterId = "";
let numberLevelId = "";
let ratingLevelId = "";

beforeAll(async () => {
  const [y] = await adminSql<{ id: string }>(
    `SELECT y.id FROM academic_years y JOIN schools s ON s.id = y.school_id WHERE s.code = 'SHA' AND y.status = 'planned' LIMIT 1`,
  );
  if (y) {
    yearId = y.id;
  } else {
    const [newYear] = await adminSql<{ id: string }>(
      `INSERT INTO academic_years (id, school_id, name, starts_on, ends_on, status, created_by)
       SELECT gen_random_uuid(), s.id, '2028/2029', '2028-09-01'::date, '2029-07-31'::date, 'planned', m.id
       FROM schools s, school_memberships m
       WHERE s.code = 'SHA' AND m.user_id = (SELECT id FROM users WHERE phone = $1)
       RETURNING id`,
      [PHONES.registrarFinance],
    );
    yearId = newYear!.id;
  }
  const levels = await adminSql<{ id: string; grading_kind: string }>(
    `SELECT l.id, l.grading_kind FROM levels l JOIN schools s ON s.id = l.school_id WHERE s.code = 'SHA'`,
  );
  numberLevelId = levels.find((l) => l.grading_kind === "number")!.id;
  ratingLevelId = levels.find((l) => l.grading_kind === "rating")!.id;
});

describe("semesters (SCH-07)", () => {
  it("adds a semester to a planned year; dates must be within the year", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/semesters", {
      yearId,
      name: "First Semester",
      startsOn: "2028-09-01",
      endsOn: "2029-01-31",
      examStartsOn: "2029-01-07",
      examEndsOn: "2029-01-31",
    });
    expect(res.status).toBe(201);
    semesterId = res.body.id;

    // Dates outside the year are refused
    const bad = await r.post("/semesters", {
      yearId,
      name: "Bad Semester",
      startsOn: "2028-08-01",
      endsOn: "2029-08-01",
    });
    expect(bad.status).toBe(400);

    // Overlapping a semester already in the year is refused
    const overlap = await r.post("/semesters", {
      yearId,
      name: "Overlap Semester",
      startsOn: "2029-01-15",
      endsOn: "2029-03-31",
    });
    expect(overlap.status).toBe(409);
  });

  it("exam dates must be both given or neither", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/semesters", {
      yearId,
      name: "Second Semester",
      startsOn: "2029-02-01",
      endsOn: "2029-07-31",
      examStartsOn: "2029-06-01",
    });
    expect(res.status).toBe(400);
    expect(res.body.error.fields.examStartsOn).toContain("both exam dates");
  });

  it("exam weeks must be inside the semester", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/semesters", {
      yearId,
      name: "Third Semester",
      startsOn: "2029-02-01",
      endsOn: "2029-07-31",
      examStartsOn: "2029-08-01",
      examEndsOn: "2029-08-15",
    });
    expect(res.status).toBe(400);
  });

  it("a semester cannot be added to the current year", async () => {
    const [current] = await adminSql<{ id: string }>(
      `SELECT y.id FROM academic_years y JOIN schools s ON s.id = y.school_id WHERE s.code = 'SHA' AND y.status = 'current' LIMIT 1`,
    );
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/semesters", {
      yearId: current!.id,
      name: "Late Semester",
      startsOn: "2027-05-01",
      endsOn: "2027-07-16",
    });
    expect(res.status).toBe(409);
  });
});

describe("marking periods (SCH-07)", () => {
  it("adds a marking period to a semester; dates must be within the semester", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/marking-periods", {
      semesterId,
      name: "Period 1",
      startsOn: "2028-09-01",
      endsOn: "2028-10-31",
    });
    expect(res.status).toBe(201);
    const periodId = res.body.id;

    // Locking needs grading.setup: the registrar is refused, the principal locks it
    const denied = await r.post(`/marking-periods/${periodId}/lock`);
    expect(denied.status).toBe(403);
    const principal = await signIn(PHONES.principal);
    const lock = await principal.post(`/marking-periods/${periodId}/lock`);
    expect(lock.status).toBe(204);

    // Already locked
    const lockAgain = await principal.post(`/marking-periods/${periodId}/lock`);
    expect(lockAgain.status).toBe(409);
  });

  it("periods cannot overlap", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/marking-periods", {
      semesterId,
      name: "Overlapping Period",
      startsOn: "2028-10-15",
      endsOn: "2028-11-30",
    });
    expect(res.status).toBe(409);
  });

  it("period dates must be within the semester", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/marking-periods", {
      semesterId,
      name: "Outside Period",
      startsOn: "2029-02-01",
      endsOn: "2029-03-31",
    });
    expect(res.status).toBe(400);
  });
});

describe("days off (SCH-07)", () => {
  it("adds a day off to a school year; duplicates are refused", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/days-off", {
      yearId,
      date: "2028-12-25",
      label: "Christmas Day",
    });
    expect(res.status).toBe(201);

    const dup = await r.post("/days-off", {
      yearId,
      date: "2028-12-25",
      label: "Christmas",
    });
    expect(dup.status).toBe(409);
  });

  it("day off must be within the school year", async () => {
    const r = await signIn(PHONES.registrarFinance);
    const res = await r.post("/days-off", {
      yearId,
      date: "2028-08-01",
      label: "Before Year",
    });
    expect(res.status).toBe(400);
  });
});

describe("grading schemes (SCH-05, SCH-06)", () => {
  it("needs grading.setup to list or change rules", async () => {
    const r = await signIn(PHONES.registrarFinance);
    expect((await r.get("/grading-schemes")).status).toBe(403);
    expect(
      (await r.post("/grading-schemes", { levelId: numberLevelId, kind: "number", definition: {} })).status,
    ).toBe(403);
    expect((await r.get("/setup-checklist")).status).toBe(403);
  });

  it("lists grading schemes by level", async () => {
    const r = await signIn(PHONES.principal);
    const res = await r.get("/grading-schemes");
    expect(res.status).toBe(200);
    expect(Array.isArray(res.body.data)).toBe(true);
    const level = res.body.data.find((l: { levelId: string }) => l.levelId === numberLevelId);
    expect(level).toBeTruthy();
    expect(level.schemes.length).toBeGreaterThan(0);
    expect(level.schemes[0]).toHaveProperty("version");
  });

  it("saves a new version on top of the current rules; old results keep theirs", async () => {
    const r = await signIn(PHONES.principal);
    const res = await r.post("/grading-schemes", {
      levelId: numberLevelId,
      kind: "number",
      definition: { passMark: 65 },
    });
    expect(res.status).toBe(201);
    expect(res.body.version).toBeGreaterThan(1);

    // The new version kept the rest of the rules
    const list = await r.get("/grading-schemes");
    const level = list.body.data.find((l: { levelId: string }) => l.levelId === numberLevelId);
    const latest = level.schemes[0];
    expect(latest.version).toBe(res.body.version);
    expect(latest.definition.passMark).toBe(65);
    expect(latest.definition.categories).toBeTruthy();
  });

  it("refuses a kind the level does not use, and a broken definition", async () => {
    const r = await signIn(PHONES.principal);
    const wrongKind = await r.post("/grading-schemes", {
      levelId: numberLevelId,
      kind: "rating",
      definition: {},
    });
    expect(wrongKind.status).toBe(400);

    const broken = await r.post("/grading-schemes", {
      levelId: numberLevelId,
      kind: "number",
      definition: { categories: [{ name: "Test", weight: 30 }] },
    });
    expect(broken.status).toBe(400);
    expect(broken.body.error.fields.definition).toBeTruthy();
  });

  it("a rating level gets the default rating scale when none is set", async () => {
    const r = await signIn(PHONES.principal);
    const res = await r.post("/grading-schemes", {
      levelId: ratingLevelId,
      kind: "rating",
      definition: {},
    });
    expect(res.status).toBe(201);
    const list = await r.get("/grading-schemes");
    const level = list.body.data.find((l: { levelId: string }) => l.levelId === ratingLevelId);
    const latest = level.schemes.find((s: { version: number }) => s.version === res.body.version);
    expect(latest.definition.scale.length).toBeGreaterThanOrEqual(2);
  });
});

describe("setup checklist (SCH-09)", () => {
  it("returns what is still missing for school setup", async () => {
    const r = await signIn(PHONES.principal);
    const res = await r.get("/setup-checklist");
    expect(res.status).toBe(200);
    expect(res.body.data).toHaveProperty("checks");
    expect(res.body.data).toHaveProperty("complete");
    for (const key of [
      "hasLevels",
      "hasClass",
      "hasSections",
      "hasSubjects",
      "hasCurrentYear",
      "hasGradingSchemes",
      "hasClassSubjects",
      "hasTeachers",
    ])
      expect(res.body.data.checks).toHaveProperty(key);
  });
});
