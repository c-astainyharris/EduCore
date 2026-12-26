// Top-bar search (16.1): one query across the records staff look up most — students
// (name, admission number, parent phone), staff names, and fees (invoice numbers, student names).
// Each group appears only for people allowed to see it; student hits keep the same record-level rules as
// GET /students (teachers see their own sections, the Finance Officer billing fields).
import { z } from "zod";
import { hasPermission } from "@educore/shared";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { sectionLabels, studentScope, teacherSectionIds } from "../students/routes.js";

const LIMIT = 6;

interface StudentHit {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  classLabel: string | null;
}

async function searchStudents(ctx: RequestCtx, q: string): Promise<StudentHit[]> {
  const access = await studentScope(ctx);
  const digits = q.replace(/\D/g, "");
  const rows = await ctx.tx.$queryRaw<{ id: string }[]>`
    SELECT s.id FROM students s
    WHERE s.search_name % lower(immutable_unaccent(${q})) OR s.search_name LIKE '%' || lower(immutable_unaccent(${q})) || '%'
       OR s.admission_number ILIKE ${"%" + q + "%"}
       OR (${digits.length >= 6} AND EXISTS (SELECT 1 FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
             WHERE sg.student_id = s.id AND sg.revoked_at IS NULL AND g.phone LIKE '%' || ${digits.slice(-8)}))
    ORDER BY similarity(s.search_name, lower(immutable_unaccent(${q}))) DESC LIMIT 50`;
  let ids = rows.map((r) => r.id);
  if (access.scope === "own") {
    const sectionIds = await teacherSectionIds(ctx.tx, ctx.membership!.id);
    const enr = await ctx.tx.enrollments.findMany({
      where: { section_id: { in: sectionIds }, status: "active" },
      select: { student_id: true },
    });
    const allowed = new Set(enr.map((e) => e.student_id));
    ids = ids.filter((id) => allowed.has(id));
  }
  if (!ids.length) return [];
  const students = await ctx.tx.students.findMany({
    where: { id: { in: ids }, status: "active" },
    take: LIMIT,
  });
  const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
  const enr = year
    ? await ctx.tx.enrollments.findMany({
        where: {
          student_id: { in: students.map((s) => s.id) },
          year_id: year.id,
          status: "active",
        },
        select: { student_id: true, section_id: true },
      })
    : [];
  const labels = await sectionLabels(
    ctx.tx,
    [...new Set(enr.map((e) => e.section_id))],
  );
  return students.map((s) => {
    const e = enr.find((x) => x.student_id === s.id);
    return {
      id: s.id,
      admissionNumber: s.admission_number,
      firstName: s.first_name,
      lastName: s.last_name,
      classLabel: e ? (labels.get(e.section_id) ?? null) : null,
    };
  });
}

interface StaffHit {
  membershipId: string;
  name: string;
  roles: string[];
}

interface FeeHit {
  invoiceId: string;
  invoiceNumber: string;
  studentName: string;
  admissionNumber: string;
  balanceMinor: number;
  currency: string;
}

async function searchStaff(ctx: RequestCtx, q: string): Promise<StaffHit[]> {
  // school_memberships has no relation to users (users is a global table), so names on
  // the membership match directly and phone/full-name matches go through a second lookup.
  const digits = q.replace(/\D/g, "");
  const phoneUsers = digits.length >= 6 || q.length >= 3
    ? await ctx.services.db.users.findMany({
        where: {
          OR: [
            { phone: { contains: digits.slice(-8) } },
            { full_name: { contains: q, mode: "insensitive" } },
          ],
        },
        select: { id: true },
        take: 50,
      })
    : [];
  const members = await ctx.tx.schoolMemberships.findMany({
    where: {
      school_id: ctx.school!.id,
      status: "active",
      OR: [
        { display_name: { contains: q, mode: "insensitive" } },
        ...(phoneUsers.length ? [{ user_id: { in: phoneUsers.map((u) => u.id) } }] : []),
      ],
    },
    orderBy: { display_name: "asc" },
    take: 30,
  });
  const mr = await ctx.tx.membershipRoles.findMany({
    where: { membership_id: { in: members.map((m) => m.id) } },
  });
  const roles = await ctx.tx.roles.findMany({
    where: { id: { in: [...new Set(mr.map((x) => x.role_id))] } },
    select: { id: true, name: true, code: true },
  });
  const portalOnly = (ids: string[]) =>
    ids.length > 0 && ids.every((id) => ["parent", "student"].includes(roles.find((r) => r.id === id)?.code ?? ""));
  return members
    .filter((m) => !portalOnly(mr.filter((x) => x.membership_id === m.id).map((x) => x.role_id)))
    .slice(0, LIMIT)
    .map((m) => ({
      membershipId: m.id,
      name: m.display_name,
      roles: mr
        .filter((x) => x.membership_id === m.id)
        .map((x) => roles.find((r) => r.id === x.role_id)?.name ?? "")
        .filter(Boolean),
    }));
}

async function searchFees(ctx: RequestCtx, q: string): Promise<FeeHit[]> {
  // Search by invoice number or student name
  const digits = q.replace(/\D/g, "");
  const rows = await ctx.tx.$queryRaw<{ id: string }[]>`
    SELECT i.id FROM invoices i
    JOIN students s ON s.id = i.student_id
    WHERE i.school_id = ${ctx.school!.id}::uuid
      AND i.status <> 'void'
      AND (i.number ILIKE ${"%" + q + "%"}
           OR s.search_name % lower(immutable_unaccent(${q}))
           OR s.search_name LIKE '%' || lower(immutable_unaccent(${q})) || '%'
           OR (${digits.length >= 6} AND s.admission_number ILIKE ${"%" + digits.slice(-8) + "%"}))
    ORDER BY
      CASE WHEN i.number ILIKE ${q + "%"} THEN 0 ELSE 1 END,
      similarity(s.search_name, lower(immutable_unaccent(${q}))) DESC
    LIMIT 50`;

  const invoices = await ctx.tx.invoices.findMany({
    where: { id: { in: rows.map((r) => r.id) } },
    take: LIMIT,
  });

  const students = await ctx.tx.students.findMany({
    where: { id: { in: invoices.map((i) => i.student_id) } },
    select: { id: true, first_name: true, last_name: true, admission_number: true },
  });

  return invoices.map((inv) => {
    const student = students.find((s) => s.id === inv.student_id);
    return {
      invoiceId: inv.id,
      invoiceNumber: inv.number,
      studentName: student ? `${student.first_name} ${student.last_name}` : "Unknown",
      admissionNumber: student?.admission_number ?? "",
      balanceMinor: Number(inv.balance_minor),
      currency: inv.currency,
    };
  });
}

export const searchRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/search",
    feature: "core",
    permission: { anyOf: ["student.read", "user.manage", "finance.read"] },
    query: z.object({ q: z.string().trim().min(2).max(80) }).strict(),
    summary: "Top-bar search across students, staff, and fees; each group needs its own permission",
    handler: async (ctx, { query }) => {
      const q = query.q.trim();
      const canStudents = hasPermission(ctx.perms, "student.read");
      const canStaff = hasPermission(ctx.perms, "user.manage");
      const canFees = hasPermission(ctx.perms, "finance.read");
      const [students, staff, fees] = await Promise.all([
        canStudents ? searchStudents(ctx, q) : Promise.resolve([]),
        canStaff ? searchStaff(ctx, q) : Promise.resolve([]),
        canFees ? searchFees(ctx, q) : Promise.resolve([]),
      ]);
      return { body: { students, staff, fees } };
    },
  }),
];
