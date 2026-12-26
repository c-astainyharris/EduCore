// Fee structures, bills, payment checking and receipts (spec 12: FIN-01, FIN-02, FIN-03, FIN-05, FIN-07).
// Money is integer minor units; every bill has one currency; LRD and USD are never added together.
import {
  feeStructureSchema,
  formatMoney,
  invoiceBulkSchema,
  invoiceCreateSchema,
  invoiceListQuery,
  paymentListQuery,
  t,
  uuidv7,
  type Currency,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay, dateOnly } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { nextCounter } from "../students/routes.js";
import { selfApprovalAllowed } from "../approvals/eligibility.js";
import { refreshInvoice } from "./routes.js";
import { remakeReceiptPdf } from "../files/links.js";
import { QUEUES } from "../../jobs/queue.js";

/** Most students a whole-class bill run may cover in one request (D55). */
export const BULK_LIMIT = 600;

const METHOD_WORD = {
  cash: "money.methodCash",
  bank_deposit: "money.methodBank",
  mobile_money: "money.methodMobile",
  other: "money.methodOther",
} as const;

async function currentYear(ctx: RequestCtx, yearId?: string) {
  const y = yearId
    ? await ctx.tx.academicYears.findFirst({ where: { id: yearId } })
    : await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
  if (!y)
    throw new AppError(yearId ? "NOT_FOUND" : "INVALID_STATE", { details: { reason: "no_current_year" } });
  return y;
}

/** Students a fee structure covers: active in the structure's year, in its class or any class of its level. */
async function coveredStudents(
  ctx: RequestCtx,
  structure: { year_id: string; class_id: string | null; level_id: string | null },
  sectionId?: string,
) {
  const classIds = structure.class_id
    ? [structure.class_id]
    : (await ctx.tx.classes.findMany({ where: { level_id: structure.level_id! }, select: { id: true } })).map(
        (c) => c.id,
      );
  const sections = await ctx.tx.sections.findMany({
    where: { class_id: { in: classIds }, ...(sectionId ? { id: sectionId } : {}) },
    select: { id: true },
  });
  if (sectionId && !sections.length)
    throw new AppError("INVALID_STATE", { details: { reason: "section_not_covered" } });
  const enr = await ctx.tx.enrollments.findMany({
    where: { year_id: structure.year_id, status: "active", section_id: { in: sections.map((s) => s.id) } },
    select: { student_id: true },
  });
  return [...new Set(enr.map((e) => e.student_id))];
}

/**
 * Make one bill and put any extra money the student already paid (same currency) toward it,
 * oldest payment first (D11). Runs inside the request transaction.
 */
async function createBill(
  ctx: RequestCtx,
  input: {
    studentId: string;
    yearId: string;
    yearStart: Date;
    structureId: string | null;
    currency: Currency;
    dueOn: string;
    lines: { name: string; amountMinor: number }[];
  },
): Promise<{ id: string; number: string; totalMinor: number }> {
  const total = input.lines.reduce((s, l) => s + l.amountMinor, 0);
  const prefix = String(ctx.school!.settings.invoice_prefix ?? "INV");
  const scope = String(input.yearStart.getUTCFullYear());
  const n = await nextCounter(ctx.tx, ctx.school!.id, "invoice", scope);
  const number = `${prefix}-${scope}-${String(n).padStart(5, "0")}`;
  const id = uuidv7();
  await ctx.tx.invoices.create({
    data: {
      id,
      school_id: ctx.school!.id,
      number,
      student_id: input.studentId,
      year_id: input.yearId,
      fee_structure_id: input.structureId,
      currency: input.currency,
      issued_on: dateOnly(isoDay(ctx.services.now())),
      due_on: dateOnly(input.dueOn),
      total_minor: total,
      balance_minor: total,
      created_by: ctx.user!.id,
    },
  });
  await ctx.tx.invoiceItems.createMany({
    data: input.lines.map((l) => ({
      id: uuidv7(),
      school_id: ctx.school!.id,
      invoice_id: id,
      name: l.name,
      amount_minor: l.amountMinor,
      created_by: ctx.user!.id,
    })),
  });
  // Extra money already paid in this currency goes toward the new bill.
  const credit = await ctx.tx.$queryRaw<{ id: string; free: bigint }[]>`
    SELECT p.id, (p.amount_minor - COALESCE((SELECT sum(a.amount_minor) FROM payment_allocations a WHERE a.payment_id = p.id), 0))::bigint AS free
    FROM payments p
    WHERE p.student_id = ${input.studentId}::uuid AND p.currency = ${input.currency}::currency_code AND p.status <> 'reversed'
    ORDER BY p.received_on, p.created_at`;
  let left = total;
  for (const c of credit) {
    const take = Math.min(left, Number(c.free));
    if (take <= 0) continue;
    await ctx.tx.paymentAllocations.create({
      data: { id: uuidv7(), school_id: ctx.school!.id, payment_id: c.id, invoice_id: id, amount_minor: take },
    });
    left -= take;
    if (!left) break;
  }
  if (left !== total) await refreshInvoice(ctx, id);
  return { id, number, totalMinor: total };
}

export const billRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/fee-structures",
    feature: "fees",
    permission: { anyOf: ["fee.setup", "finance.read", "invoice.create"] },
    summary: "Fee structures of the current year with their lines and how many bills each made (FIN-01)",
    handler: async (ctx) => {
      const year = await currentYear(ctx);
      const rows = await ctx.tx.feeStructures.findMany({
        where: { year_id: year.id },
        orderBy: { name: "asc" },
      });
      const items = await ctx.tx.feeItems.findMany({
        where: { structure_id: { in: rows.map((r) => r.id) } },
        orderBy: { due_on: "asc" },
      });
      const levels = await ctx.tx.levels.findMany({
        where: { id: { in: rows.map((r) => r.level_id).filter((x): x is string => !!x) } },
      });
      const classes = await ctx.tx.classes.findMany({
        where: { id: { in: rows.map((r) => r.class_id).filter((x): x is string => !!x) } },
      });
      const counts = await ctx.tx.invoices.groupBy({
        by: ["fee_structure_id"],
        where: { fee_structure_id: { in: rows.map((r) => r.id) }, status: { not: "void" } },
        _count: { _all: true },
      });
      return {
        body: {
          year: { id: year.id, name: year.name },
          data: rows.map((r) => {
            const lines = items.filter((i) => i.structure_id === r.id);
            return {
              id: r.id,
              name: r.name,
              currency: r.currency,
              covers: r.class_id
                ? {
                    kind: "class",
                    id: r.class_id,
                    name: classes.find((c) => c.id === r.class_id)?.name ?? "",
                  }
                : {
                    kind: "level",
                    id: r.level_id,
                    name: levels.find((l) => l.id === r.level_id)?.name ?? "",
                  },
              items: lines.map((i) => ({
                id: i.id,
                name: i.name,
                amountMinor: Number(i.amount_minor),
                dueOn: isoDay(i.due_on),
              })),
              totalMinor: lines.reduce((s, i) => s + Number(i.amount_minor), 0),
              billsMade: counts.find((c) => c.fee_structure_id === r.id)?._count._all ?? 0,
            };
          }),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/fee-structures",
    feature: "fees",
    permission: "fee.setup",
    body: feeStructureSchema,
    summary: "Make a fee structure for one class or a whole level, in one currency (FIN-01)",
    handler: async (ctx, { body }) => {
      const year = await currentYear(ctx, body.yearId);
      if (body.classId && !(await ctx.tx.classes.findFirst({ where: { id: body.classId } })))
        throw new AppError("NOT_FOUND");
      if (body.levelId && !(await ctx.tx.levels.findFirst({ where: { id: body.levelId } })))
        throw new AppError("NOT_FOUND");
      const id = uuidv7();
      await ctx.tx.feeStructures.create({
        data: {
          id,
          school_id: ctx.school!.id,
          year_id: year.id,
          class_id: body.classId ?? null,
          level_id: body.levelId ?? null,
          currency: body.currency,
          name: body.name,
          created_by: ctx.user!.id,
        },
      });
      await ctx.tx.feeItems.createMany({
        data: body.items.map((i) => ({
          id: uuidv7(),
          school_id: ctx.school!.id,
          structure_id: id,
          name: i.name,
          amount_minor: i.amountMinor,
          due_on: dateOnly(i.dueOn),
          created_by: ctx.user!.id,
        })),
      });
      await audit(ctx, {
        action: "fee_structure.create",
        targetType: "fee_structure",
        targetId: id,
        diff: body,
      });
      return { status: 201, body: { id } };
    },
  }),
  route({
    method: "put",
    path: "/fee-structures/:id",
    feature: "fees",
    permission: "fee.setup",
    body: feeStructureSchema,
    summary: "Change a fee structure, only while no bills have been made from it (FIN-01)",
    handler: async (ctx, { params, body }) => {
      const s = await ctx.tx.feeStructures.findFirst({ where: { id: idParam(params) } });
      if (!s) throw new AppError("NOT_FOUND");
      // Bills already sent to parents are never changed behind their backs; reduce or cancel them instead.
      if (await ctx.tx.invoices.count({ where: { fee_structure_id: s.id } }))
        throw new AppError("INVALID_STATE", { details: { reason: "bills_exist" } });
      await ctx.tx.feeItems.deleteMany({ where: { structure_id: s.id } });
      await ctx.tx.feeStructures.update({
        where: { id: s.id },
        data: {
          name: body.name,
          currency: body.currency,
          class_id: body.classId ?? null,
          level_id: body.levelId ?? null,
        },
      });
      await ctx.tx.feeItems.createMany({
        data: body.items.map((i) => ({
          id: uuidv7(),
          school_id: ctx.school!.id,
          structure_id: s.id,
          name: i.name,
          amount_minor: i.amountMinor,
          due_on: dateOnly(i.dueOn),
          created_by: ctx.user!.id,
        })),
      });
      await audit(ctx, {
        action: "fee_structure.update",
        targetType: "fee_structure",
        targetId: s.id,
        diff: body,
      });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/invoices",
    feature: "fees",
    permission: "invoice.create",
    body: invoiceCreateSchema,
    summary: "Make one bill for a student, from a fee structure or with its own lines (FIN-02, FIN-03)",
    handler: async (ctx, { body }) => {
      const student = await ctx.tx.students.findFirst({ where: { id: body.studentId, status: "active" } });
      if (!student) throw new AppError("NOT_FOUND");
      if (body.feeStructureId) {
        const s = await ctx.tx.feeStructures.findFirst({ where: { id: body.feeStructureId } });
        if (!s) throw new AppError("NOT_FOUND");
        if (!(await coveredStudents(ctx, s)).includes(student.id))
          throw new AppError("INVALID_STATE", { details: { reason: "student_not_covered" } });
        if (
          await ctx.tx.invoices.findFirst({
            where: { student_id: student.id, fee_structure_id: s.id, status: { not: "void" } },
          })
        )
          throw new AppError("INVALID_STATE", { details: { reason: "already_billed" } });
        const items = await ctx.tx.feeItems.findMany({
          where: { structure_id: s.id },
          orderBy: { due_on: "asc" },
        });
        const year = await currentYear(ctx, s.year_id);
        const bill = await createBill(ctx, {
          studentId: student.id,
          yearId: s.year_id,
          yearStart: year.starts_on,
          structureId: s.id,
          currency: s.currency,
          dueOn: isoDay(items[0]!.due_on),
          lines: items.map((i) => ({ name: i.name, amountMinor: Number(i.amount_minor) })),
        });
        await audit(ctx, {
          action: "invoice.create",
          targetType: "invoice",
          targetId: bill.id,
          diff: { structure: s.id },
        });
        return { status: 201, body: bill };
      }
      const year = await currentYear(ctx);
      const bill = await createBill(ctx, {
        studentId: student.id,
        yearId: year.id,
        yearStart: year.starts_on,
        structureId: null,
        currency: body.currency!,
        dueOn: body.dueOn!,
        lines: body.items!,
      });
      await audit(ctx, {
        action: "invoice.create",
        targetType: "invoice",
        targetId: bill.id,
        diff: { items: body.items },
      });
      return { status: 201, body: bill };
    },
  }),
  route({
    method: "post",
    path: "/invoices/bulk",
    feature: "fees",
    permission: "invoice.create",
    body: invoiceBulkSchema,
    summary: "Make bills from a fee structure for every student it covers who has none yet (FIN-02, D55)",
    handler: async (ctx, { body }) => {
      const s = await ctx.tx.feeStructures.findFirst({ where: { id: body.feeStructureId } });
      if (!s) throw new AppError("NOT_FOUND");
      const studentIds = await coveredStudents(ctx, s, body.sectionId);

      // For large batches, use the worker queue
      if (studentIds.length > 100) {
        const jobId = await ctx.services.jobs.send(
          ctx.tx,
          QUEUES.billsBulk,
          {
            schoolId: ctx.school!.id,
            feeStructureId: body.feeStructureId,
            sectionId: body.sectionId,
            userId: ctx.user!.id,
          },
          { singletonKey: `bulk:${body.feeStructureId}:${body.sectionId ?? "all"}` },
        );
        await audit(ctx, {
          action: "invoice.bulk_queued",
          targetType: "fee_structure",
          targetId: s.id,
          diff: { sectionId: body.sectionId ?? null, studentCount: studentIds.length },
        });
        return { body: { queued: true, jobId, studentCount: studentIds.length } };
      }

      // For smaller batches, process inline (existing behavior)
      if (studentIds.length > BULK_LIMIT)
        throw new AppError("INVALID_STATE", { details: { reason: "too_many", limit: BULK_LIMIT } });
      const already = new Set(
        (
          await ctx.tx.invoices.findMany({
            where: { fee_structure_id: s.id, status: { not: "void" }, student_id: { in: studentIds } },
            select: { student_id: true },
          })
        ).map((i) => i.student_id),
      );
      const items = await ctx.tx.feeItems.findMany({
        where: { structure_id: s.id },
        orderBy: { due_on: "asc" },
      });
      const year = await currentYear(ctx, s.year_id);
      const lines = items.map((i) => ({ name: i.name, amountMinor: Number(i.amount_minor) }));
      let created = 0;
      for (const studentId of studentIds) {
        if (already.has(studentId)) continue;
        await createBill(ctx, {
          studentId,
          yearId: s.year_id,
          yearStart: year.starts_on,
          structureId: s.id,
          currency: s.currency,
          dueOn: isoDay(items[0]!.due_on),
          lines,
        });
        created++;
      }
      const totalMinor = created * lines.reduce((a, l) => a + l.amountMinor, 0);
      await audit(ctx, {
        action: "invoice.bulk",
        targetType: "fee_structure",
        targetId: s.id,
        diff: { sectionId: body.sectionId ?? null, created, skipped: already.size },
      });
      return { body: { created, skipped: already.size, currency: s.currency, totalMinor } };
    },
  }),
  route({
    method: "get",
    path: "/invoices",
    feature: "fees",
    permission: { anyOf: ["finance.read", "invoice.create"] },
    query: invoiceListQuery,
    summary: "Bills for a class, a student or a fee structure, with what is still owed",
    handler: async (ctx, { query }) => {
      let studentFilter: string[] | undefined;
      if (query.sectionId) {
        const year = await currentYear(ctx);
        const enr = await ctx.tx.enrollments.findMany({
          where: { section_id: query.sectionId, year_id: year.id, status: "active" },
          select: { student_id: true },
        });
        studentFilter = enr.map((e) => e.student_id);
      }
      if (query.studentId)
        studentFilter = studentFilter
          ? studentFilter.filter((x) => x === query.studentId)
          : [query.studentId];
      const rows = await ctx.tx.invoices.findMany({
        where: {
          ...(studentFilter ? { student_id: { in: studentFilter } } : {}),
          ...(query.feeStructureId ? { fee_structure_id: query.feeStructureId } : {}),
          ...(query.status ? { status: query.status } : {}),
        },
        orderBy: [{ issued_on: "desc" }, { number: "desc" }],
        take: 500,
      });
      const students = await ctx.tx.students.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.student_id))] } },
        select: { id: true, first_name: true, last_name: true, admission_number: true },
      });
      return {
        body: {
          data: rows.map((r) => {
            const st = students.find((s) => s.id === r.student_id)!;
            return {
              id: r.id,
              number: r.number,
              studentId: r.student_id,
              studentName: `${st.first_name} ${st.last_name}`,
              admissionNumber: st.admission_number,
              currency: r.currency,
              totalMinor: Number(r.total_minor),
              balanceMinor: Number(r.balance_minor),
              issuedOn: isoDay(r.issued_on),
              dueOn: isoDay(r.due_on),
              status: r.status,
            };
          }),
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/payments",
    feature: "fees",
    permission: { anyOf: ["finance.read", "payment.record", "payment.verify"] },
    query: paymentListQuery,
    summary: "Payments, for example those still waiting to be checked (FIN-05)",
    handler: async (ctx, { query }) => {
      const rows = await ctx.tx.payments.findMany({
        where: {
          ...(query.status ? { status: query.status } : {}),
          ...(query.on ? { received_on: dateOnly(query.on) } : {}),
        },
        orderBy: [{ received_on: "desc" }, { created_at: "desc" }],
        take: 300,
      });
      const students = await ctx.tx.students.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.student_id))] } },
        select: { id: true, first_name: true, last_name: true, admission_number: true },
      });
      const users = await ctx.tx.users.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.recorder_id))] } },
        select: { id: true, full_name: true },
      });
      const receipts = await ctx.tx.receipts.findMany({
        where: { payment_id: { in: rows.map((r) => r.id) } },
      });
      return {
        body: {
          data: rows.map((p) => {
            const st = students.find((s) => s.id === p.student_id)!;
            return {
              id: p.id,
              studentId: p.student_id,
              studentName: `${st.first_name} ${st.last_name}`,
              admissionNumber: st.admission_number,
              amountMinor: Number(p.amount_minor),
              currency: p.currency,
              method: p.method,
              externalReference: p.external_reference,
              receivedOn: isoDay(p.received_on),
              status: p.status,
              receiptNumber: receipts.find((r) => r.payment_id === p.id)?.number ?? null,
              recordedBy: users.find((u) => u.id === p.recorder_id)?.full_name ?? "",
              mine: p.recorder_id === ctx.user!.id,
            };
          }),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/payments/:id/verify",
    feature: "fees",
    permission: "payment.verify",
    summary: "Mark a mobile money or bank payment as checked against the statement (FIN-05, SOD-01)",
    handler: async (ctx, { params }) => {
      const p = await ctx.tx.payments.findFirst({ where: { id: idParam(params) } });
      if (!p) throw new AppError("NOT_FOUND");
      if (p.status !== "unverified") throw new AppError("INVALID_STATE");
      // The person who recorded the money does not check it, unless the school runs with one office person.
      let selfApproved = false;
      if (p.recorder_id === ctx.user!.id) {
        selfApproved = await selfApprovalAllowed(
          ctx.tx,
          ctx.school!.settings,
          "payment.verify",
          ctx.user!.id,
          ctx.services.now(),
        );
        if (!selfApproved) throw new AppError("SELF_APPROVAL");
      }
      await ctx.tx.payments.update({
        where: { id: p.id },
        data: { status: "verified", verified_by: ctx.user!.id, verified_at: ctx.services.now() },
      });
      await remakeReceiptPdf(ctx, p.id);
      await audit(ctx, { action: "payment.verify", targetType: "payment", targetId: p.id, selfApproved });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "get",
    path: "/payments/:id/receipt",
    feature: "fees",
    permission: { anyOf: ["finance.read", "payment.record"] },
    summary: "Receipt details for printing; the screen prints the receipt layout (FIN-07)",
    handler: async (ctx, { params }) => {
      const p = await ctx.tx.payments.findFirst({ where: { id: idParam(params) } });
      if (!p) throw new AppError("NOT_FOUND");
      const r = await ctx.tx.receipts.findFirst({ where: { payment_id: p.id } });
      if (!r) throw new AppError("NOT_FOUND");
      const s = await ctx.tx.students.findUniqueOrThrow({ where: { id: p.student_id } });
      const school = await ctx.tx.schools.findUniqueOrThrow({ where: { id: ctx.school!.id } });
      const recorder = await ctx.tx.users.findUnique({
        where: { id: p.recorder_id },
        select: { full_name: true },
      });
      const allocations = await ctx.tx.paymentAllocations.findMany({ where: { payment_id: p.id } });
      const invoices = await ctx.tx.invoices.findMany({
        where: { id: { in: allocations.map((a) => a.invoice_id) } },
      });
      const allocated = allocations.reduce((sum, a) => sum + Number(a.amount_minor), 0);
      const money = (minor: number) => formatMoney({ amountMinor: minor, currency: p.currency });
      return {
        body: {
          school: {
            name: school.name,
            address: school.address,
            contact: [school.email && `Email: ${school.email}`, school.phone && `Tel: ${school.phone}`]
              .filter(Boolean)
              .join(" · "),
          },
          receiptNumber: r.number,
          studentName: `${s.first_name} ${s.last_name}`,
          admissionNumber: s.admission_number,
          amount: money(Number(p.amount_minor)),
          method: t(METHOD_WORD[p.method]),
          receivedOn: isoDay(p.received_on),
          paidToward: allocations.map((a) => ({
            label: invoices.find((i) => i.id === a.invoice_id)?.number ?? "",
            amount: money(Number(a.amount_minor)),
          })),
          extraPaid: Number(p.amount_minor) > allocated ? money(Number(p.amount_minor) - allocated) : null,
          waitingToCheck: p.status === "unverified",
          cancelled: p.status === "reversed",
          recordedBy: recorder?.full_name ?? "",
        },
      };
    },
  }),
];
