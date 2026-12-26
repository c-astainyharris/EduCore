// Top-bar search (16.1): students follow the same record rules as GET /students,
// and the staff group only appears for people who may manage staff.
import { describe, expect, it } from "vitest";
import { PHONES, signIn } from "./helpers.js";

describe("top-bar search", () => {
  it("a teacher finds students in their own sections; staff stay hidden", async () => {
    const t = await signIn(PHONES.teacherMath); // teaches Grade 7 only
    const own = await t.get("/search?q=Isaac");
    expect(own.status).toBe(200);
    expect(own.body.students.length).toBeGreaterThan(0);
    expect(own.body.students[0].lastName).toBe("Nyumah");
    expect(own.body.students[0].classLabel).toBeTruthy();
    expect(own.body.staff).toEqual([]);

    // A Grade 10 student is not in the teacher's sections.
    const other = await t.get("/search?q=Peter Doe");
    expect(other.status).toBe(200);
    expect(other.body.students).toEqual([]);
  });

  it("the owner finds students and staff together", async () => {
    const o = await signIn(PHONES.owner);
    const res = await o.get("/search?q=Samuel");
    expect(res.status).toBe(200);
    expect(res.body.staff.some((s: { name: string }) => s.name.includes("Samuel"))).toBe(true);

    const stu = await o.get("/search?q=Isaac");
    expect(stu.body.students.some((s: { lastName: string }) => s.lastName === "Nyumah")).toBe(true);
  });

  it("needs two letters, and staff results need user.manage", async () => {
    const vp = await signIn(PHONES.vp); // reads students, cannot manage staff
    const res = await vp.get("/search?q=Samuel");
    expect(res.status).toBe(200);
    expect(res.body.staff).toEqual([]);

    const short = await vp.get("/search?q=a");
    expect(short.status).toBe(400);
  });
});
