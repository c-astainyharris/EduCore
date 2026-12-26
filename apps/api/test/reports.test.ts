// The Reports page's class list (REP): one section or a whole class, Excel/CSV downloads
// logged in data_export_logs, teachers limited to their own sections, billing staff refused.
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn } from "./helpers.js";

const sectionId = async (className: string, sectionName: string) =>
  (
    await adminSql<{ id: string }>(
      `SELECT s.id FROM sections s JOIN classes c ON c.id = s.class_id
       WHERE c.name = $1 AND s.name = $2`,
      [className, sectionName],
    )
  )[0]!.id;
const classId = async (className: string) =>
  (await adminSql<{ id: string }>("SELECT id FROM classes WHERE name = $1", [className]))[0]!.id;

describe("class list report", () => {
  it("lists a section's students with admission numbers and guardian phones", async () => {
    const owner = await signIn(PHONES.owner);
    const sec7a = await sectionId("Grade 7", "A");
    const res = await owner.get(`/reports/class-list?sectionId=${sec7a}`);
    expect(res.status).toBe(200);
    const { count, rows, title } = res.body.data;
    expect(count).toBeGreaterThan(5);
    expect(title).toContain("Grade 7");
    const toe = rows.find((r: { name: string }) => r.name.includes("Toe"));
    expect(toe).toBeTruthy();
    expect(toe.admissionNumber).toMatch(/^SHA-2026-/);
    // Rebecca Toe is Aaron's verified guardian.
    expect(toe.guardian).toContain("Rebecca");
    expect(toe.phone).toBe("+231770000050");
  });

  it("a whole class spans all its sections", async () => {
    const owner = await signIn(PHONES.owner);
    const cls = await classId("Grade 7");
    const all = await owner.get(`/reports/class-list?classId=${cls}`);
    const sec7a = await sectionId("Grade 7", "A");
    const sec7b = await sectionId("Grade 7", "B");
    const a = await owner.get(`/reports/class-list?sectionId=${sec7a}`);
    const b = await owner.get(`/reports/class-list?sectionId=${sec7b}`);
    expect(all.body.data.count).toBe(a.body.data.count + b.body.data.count);
    // Section B may be empty in the seed; the whole-class list is never smaller.
    expect(all.body.data.count).toBeGreaterThanOrEqual(a.body.data.count);
  });

  it("downloads as CSV and writes a data export log", async () => {
    const owner = await signIn(PHONES.owner);
    const sec7a = await sectionId("Grade 7", "A");
    const res = await owner.agent
      .get(`/api/v1/reports/class-list?sectionId=${sec7a}&format=csv`)
      .buffer(true)
      .parse((r, cb) => {
        const chunks: Buffer[] = [];
        r.on("data", (c: Buffer) => chunks.push(c));
        r.on("end", () => cb(null, Buffer.concat(chunks).toString("utf8")));
      });
    expect(res.status).toBe(200);
    expect(res.headers["content-type"]).toContain("text/csv");
    expect(res.body).toContain("Admission No.");
    expect(res.body).toContain("Johnson");
    const logs = await adminSql<{ what: string; rows: number }>(
      "SELECT what, rows FROM data_export_logs WHERE what = 'reports.class_list' ORDER BY created_at DESC LIMIT 1",
    );
    expect(logs[0]!.rows).toBeGreaterThan(0);
  });

  it("a teacher gets only their own sections; billing staff are refused", async () => {
    const teacher = await signIn(PHONES.teacherMath);
    const own = await sectionId("Grade 7", "A");
    const other = await sectionId("Grade 7", "B");
    const mine = await teacher.get(`/reports/class-list?sectionId=${own}`);
    expect(mine.status).toBe(200);
    expect(mine.body.data.count).toBeGreaterThan(0);
    const notMine = await teacher.get(`/reports/class-list?sectionId=${other}`);
    expect(notMine.status).toBe(200);
    expect(notMine.body.data.count).toBe(0);

    const finance = await signIn(PHONES.finance);
    const denied = await finance.get(`/reports/class-list?sectionId=${own}`);
    expect(denied.status).toBe(403);
  });

  it("refuses when neither or both ids are given, and 404s an unknown section", async () => {
    const owner = await signIn(PHONES.owner);
    expect((await owner.get("/reports/class-list")).status).toBe(400);
    const sec = await sectionId("Grade 7", "A");
    const cls = await classId("Grade 7");
    expect((await owner.get(`/reports/class-list?sectionId=${sec}&classId=${cls}`)).status).toBe(400);
    expect(
      (await owner.get("/reports/class-list?sectionId=00000000-0000-7000-8000-000000000000"))
        .status,
    ).toBe(404);
  });
});
