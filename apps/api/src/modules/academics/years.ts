// Creating a school year (SCH-02): semesters, marking periods, exam weeks and days off. A new
// year starts as "planned"; the year start (STU-14) makes it current. Dates are checked here so
// the school gets a plain message; the database also refuses overlapping years.
import { academicYearCreateSchema, uuidv7, type AcademicYearCreate } from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { route, type RouteDef } from "../../http/registry.js";

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);

/** Every date inside its parent, in order, without overlaps. Returns the first problem found. */
export function yearProblems(y: AcademicYearCreate): Record<string, string> | null {
  if (y.endsOn <= y.startsOn) return { endsOn: "The year must end after it starts" };
  const [a, b] = y.name.split("/").map(Number);
  if (b !== a! + 1 || Number(y.startsOn.slice(0, 4)) !== a)
    return { name: "The name must match the years, like 2027/2028" };
  let last = "";
  for (const [i, s] of y.semesters.entries()) {
    const at = `semesters.${i}`;
    if (s.endsOn <= s.startsOn) return { [at]: `${s.name}: ends before it starts` };
    if (s.startsOn < y.startsOn || s.endsOn > y.endsOn) return { [at]: `${s.name}: outside the school year` };
    if (s.startsOn <= last) return { [at]: `${s.name}: overlaps the semester before` };
    last = s.endsOn;
    if (!!s.examStartsOn !== !!s.examEndsOn) return { [at]: `${s.name}: give both exam dates` };
    if (
      s.examStartsOn &&
      (s.examStartsOn > s.examEndsOn! || s.examStartsOn < s.startsOn || s.examEndsOn! > s.endsOn)
    )
      return { [at]: `${s.name}: exam weeks must be inside the semester` };
    let lastP = "";
    for (const p of s.periods) {
      if (p.endsOn < p.startsOn) return { [at]: `${p.name}: ends before it starts` };
      if (p.startsOn < s.startsOn || p.endsOn > s.endsOn) return { [at]: `${p.name}: outside ${s.name}` };
      if (p.startsOn <= lastP) return { [at]: `${p.name}: overlaps the period before` };
      lastP = p.endsOn;
    }
  }
  if (new Set(y.daysOff.map((o) => o.date)).size !== y.daysOff.length)
    return { daysOff: "A day off is listed twice" };
  for (const off of y.daysOff)
    if (off.date < y.startsOn || off.date > y.endsOn)
      return { daysOff: `${off.label}: outside the school year` };
  return null;
}

export const yearRoutes: RouteDef[] = [
  route({
    method: "post",
    path: "/academic-years",
    feature: "core",
    permission: "academic.setup",
    body: academicYearCreateSchema,
    summary:
      "Add a school year with semesters, periods, exam weeks and days off; it starts as planned (SCH-02)",
    handler: async (ctx, { body }) => {
      const problems = yearProblems(body);
      if (problems) throw new AppError("VALIDATION_FAILED", { fields: problems });
      const overlap = await ctx.tx.academicYears.findFirst({
        where: { starts_on: { lte: d(body.endsOn) }, ends_on: { gte: d(body.startsOn) } },
      });
      if (overlap) throw new AppError("DATE_OVERLAP", { details: { year: overlap.name } });
      const sameName = await ctx.tx.academicYears.findFirst({ where: { name: body.name } });
      if (sameName) throw new AppError("INVALID_STATE", { details: { reason: "name_taken", what: "year" } });

      const yearId = uuidv7();
      const school = ctx.school!.id;
      await ctx.tx.academicYears.create({
        data: {
          id: yearId,
          school_id: school,
          name: body.name,
          starts_on: d(body.startsOn),
          ends_on: d(body.endsOn),
          status: "planned",
          created_by: ctx.user!.id,
        },
      });
      for (const [i, s] of body.semesters.entries()) {
        const semId = uuidv7();
        await ctx.tx.semesters.create({
          data: {
            id: semId,
            school_id: school,
            year_id: yearId,
            sequence: i + 1,
            name: s.name,
            starts_on: d(s.startsOn),
            ends_on: d(s.endsOn),
            exam_starts_on: s.examStartsOn ? d(s.examStartsOn) : null,
            exam_ends_on: s.examEndsOn ? d(s.examEndsOn) : null,
            created_by: ctx.user!.id,
          },
        });
        for (const [k, p] of s.periods.entries())
          await ctx.tx.markingPeriods.create({
            data: {
              id: uuidv7(),
              school_id: school,
              semester_id: semId,
              sequence: k + 1,
              name: p.name,
              starts_on: d(p.startsOn),
              ends_on: d(p.endsOn),
              created_by: ctx.user!.id,
            },
          });
      }
      for (const off of body.daysOff)
        await ctx.tx.calendarDaysOff.create({
          data: {
            id: uuidv7(),
            school_id: school,
            year_id: yearId,
            date: d(off.date),
            label: off.label,
            created_by: ctx.user!.id,
          },
        });
      await audit(ctx, {
        action: "year.create",
        targetType: "academic_year",
        targetId: yearId,
        diff: { name: body.name },
      });
      return { status: 201, body: { id: yearId } };
    },
  }),
];
