// Fees and payments (spec 12: FIN-01..15; 12.3 record-payment transaction; D10, D11).
// Integer minor units only. LRD and USD are never added together.
import { z } from "zod";
import { allocatePayment, invoiceStatus } from "@educore/calc";
import {
  CURRENCIES,
  formatMoney,
  paymentCreateSchema,
  reasonSchema,
  uuidv7,
  totalsByCurrency,
  type Currency,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { withIdempotency } from "../../http/idempotency.js";
import { dateOnly, idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { QUEUES } from "../../jobs/queue.js";
import { remakeReceiptPdf } from "../files/links.js";
import { nextCounter } from "../students/routes.js";
import { selfApprovalAllowed } from "../approvals/eligibility.js";
import { notifyPermission, notifyUsers } from "../notifications/notify.js";
import { billRoutes } from "./bills.js";

const DAYS_BACK = 3;

async function dayIsClosed(ctx: RequestCtx, recorderId: string, date: string): Promise<boolean> {
  const c = await ctx.tx.dayCloses.findFirst({ where: { recorder_id: recorderId, date: dateOnly(date) } });
  return !!c;
}

/** Recompute an invoice's cached balance from the ledger (12.2). */
export async function refreshInvoice(ctx: RequestCtx, invoiceId: string) {
  const rows = await ctx.tx.$queryRaw<
    { total: bigint; discounts: bigint; allocated: bigint; status: string }[]
  >`
    SELECT i.total_minor AS total, i.status::text AS status,
      COALESCE((SELECT sum(d.amount_minor) FROM discounts d WHERE d.invoice_id = i.id AND d.status = 'approved'), 0)::bigint AS discounts,
      COALESCE((SELECT sum(a.amount_minor) FROM payment_allocations a JOIN payments p ON p.id = a.payment_id
                WHERE a.invoice_id = i.id AND p.status <> 'reversed'), 0)::bigint AS allocated
    FROM invoices i WHERE i.id = ${invoiceId}::uuid`;
  const r = rows[0]!;
  const balance = Number(r.total) - Number(r.discounts) - Number(r.allocated);
  if (balance < 0) throw new AppError("INVALID_STATE", { details: { reason: "ledger_mismatch" } });
  await ctx.tx.invoices.update({
    where: { id: invoiceId },
    data: { balance_minor: balance, status: invoiceStatus(Number(r.total), balance, r.status === "void") },
  });
}

async function recordPayment(ctx: RequestCtx, body: z.infer<typeof paymentCreateSchema>) {
  const today = isoDay(ctx.services.now());
  const earliest = isoDay(new Date(ctx.services.now().getTime() - DAYS_BACK * 86_400_000));
  if (body.receivedOn > today || body.receivedOn < earliest)
    throw new AppError("VALIDATION_FAILED", { fields: { receivedOn: "Use today or up to 3 days back" } });
  const student = await ctx.tx.students.findUnique({ where: { id: body.studentId } });
  if (!student) throw new AppError("NOT_FOUND");

  // Lock the student's open bills in this currency, in id order (avoids deadlocks).
  const open = await ctx.tx.$queryRaw<
    { id: string; balance_minor: bigint; due_on: Date; issued_on: Date; currency: Currency }[]
  >`
    SELECT id, balance_minor, due_on, issued_on, currency FROM invoices
    WHERE student_id = ${body.studentId}::uuid AND currency = ${body.currency}::currency_code AND status IN ('issued','partly_paid')
    ORDER BY id FOR UPDATE`;
  if (await dayIsClosed(ctx, ctx.user!.id, body.receivedOn)) throw new AppError("DAY_CLOSED");

  const paymentId = uuidv7();
  const cash = body.method === "cash";
  await ctx.tx.payments.create({
    data: {
      id: paymentId,
      school_id: ctx.school!.id,
      student_id: body.studentId,
      amount_minor: body.amountMinor,
      currency: body.currency,
      method: body.method,
      external_reference: body.externalReference ?? null,
      received_on: dateOnly(body.receivedOn),
      recorder_id: ctx.user!.id,
      status: cash ? "verified" : "unverified",
      verified_by: cash ? ctx.user!.id : null,
      verified_at: cash ? ctx.services.now() : null,
      created_by: ctx.user!.id,
    },
  });
  const { allocations, creditMinor } = allocatePayment(
    body.amountMinor,
    body.currency,
    open.map((o) => ({
      id: o.id,
      currency: o.currency,
      balanceMinor: Number(o.balance_minor),
      dueOn: isoDay(o.due_on),
      issuedOn: isoDay(o.issued_on),
    })),
  );
  for (const a of allocations) {
    await ctx.tx.paymentAllocations.create({
      data: {
        id: uuidv7(),
        school_id: ctx.school!.id,
        payment_id: paymentId,
        invoice_id: a.invoiceId,
        amount_minor: a.amountMinor,
      },
    });
    await refreshInvoice(ctx, a.invoiceId);
  }
  const prefix = String(ctx.school!.settings.receipt_prefix ?? "RCP");
  const n = await nextCounter(ctx.tx, ctx.school!.id, "receipt", "");
  const receiptNumber = `${prefix}-${String(n).padStart(6, "0")}`;
  await ctx.tx.receipts.create({
    data: { id: uuidv7(), school_id: ctx.school!.id, number: receiptNumber, payment_id: paymentId },
  });
  await audit(ctx, {
    action: "payment.record",
    targetType: "payment",
    targetId: paymentId,
    diff: { amountMinor: body.amountMinor, currency: body.currency, method: body.method, receiptNumber },
  });
  await ctx.services.jobs.send(ctx.tx, QUEUES.pdfReceipt, { schoolId: ctx.school!.id, paymentId });
  if (!cash)
    // Mobile money and bank money waits for a second person to check it (FIN-05).
    await notifyPermission(
      ctx,
      "payment.verify",
      {
        kind: "payment.to_check",
        title: `Payment to check: ${receiptNumber} — ${formatMoney({ amountMinor: body.amountMinor, currency: body.currency })} (${body.method})`,
        link: "/fees/checking",
      },
      ctx.user!.id,
    );
  const invoices = await ctx.tx.invoices.findMany({
    where: { id: { in: allocations.map((a) => a.invoiceId) } },
    select: { id: true, number: true },
  });
  return {
    status: 201,
    body: {
      paymentId,
      status: cash ? "verified" : "unverified",
      receiptNumber,
      allocations: allocations.map((a) => ({
        invoiceId: a.invoiceId,
        invoiceNumber: invoices.find((i) => i.id === a.invoiceId)?.number,
        amountMinor: a.amountMinor,
      })),
      creditMinor,
      receiptPdfStatus: "queued",
    },
  };
}

export const financeRoutes: RouteDef[] = [
  ...billRoutes,
  route({
    method: "post",
    path: "/payments",
    feature: "fees",
    permission: "payment.record",
    body: paymentCreateSchema,
    idempotent: true,
    summary: "Record a payment: allocate, receipt, audit in one transaction (FIN-04..07, 12.3)",
    handler: async (ctx, { body }) =>
      withIdempotency(ctx, "payments.create", body, () => recordPayment(ctx, body)),
  }),
  route({
    method: "get",
    path: "/students/:id/statement",
    feature: "fees",
    permission: { anyOf: ["finance.read", "payment.record"] },
    query: z.object({ currency: z.enum(CURRENCIES).optional() }).strict(),
    summary: "Student statement per currency: bills, payments, balance (FIN-15)",
    handler: async (ctx, { params, query }) => {
      const studentId = idParam(params);
      const student = await ctx.tx.students.findUnique({ where: { id: studentId } });
      if (!student) throw new AppError("NOT_FOUND");
      const invoices = await ctx.tx.invoices.findMany({
        where: { student_id: studentId, ...(query.currency ? { currency: query.currency } : {}) },
        orderBy: { issued_on: "asc" },
      });
      const payments = await ctx.tx.payments.findMany({
        where: { student_id: studentId, ...(query.currency ? { currency: query.currency } : {}) },
        orderBy: { received_on: "asc" },
      });
      const receipts = await ctx.tx.receipts.findMany({
        where: { payment_id: { in: payments.map((p) => p.id) } },
      });
      const allocated = await ctx.tx.paymentAllocations.findMany({
        where: { payment_id: { in: payments.map((p) => p.id) } },
      });
      const live = payments.filter((p) => p.status !== "reversed");
      const credit = totalsByCurrency(
        live.map((p) => ({
          currency: p.currency,
          amountMinor:
            Number(p.amount_minor) -
            allocated.filter((a) => a.payment_id === p.id).reduce((s, a) => s + Number(a.amount_minor), 0),
        })),
      );
      const owed = totalsByCurrency(
        invoices
          .filter((i) => i.status !== "void")
          .map((i) => ({ currency: i.currency, amountMinor: Number(i.balance_minor) })),
      );
      return {
        body: {
          student: {
            id: student.id,
            name: `${student.first_name} ${student.last_name}`,
            admissionNumber: student.admission_number,
          },
          owed,
          extraPaid: credit,
          bills: invoices.map((i) => ({
            id: i.id,
            number: i.number,
            currency: i.currency,
            issuedOn: isoDay(i.issued_on),
            dueOn: isoDay(i.due_on),
            totalMinor: Number(i.total_minor),
            balanceMinor: Number(i.balance_minor),
            status: i.status,
          })),
          payments: payments.map((p) => ({
            id: p.id,
            currency: p.currency,
            amountMinor: Number(p.amount_minor),
            method: p.method,
            receivedOn: isoDay(p.received_on),
            status: p.status,
            receiptNumber: receipts.find((r) => r.payment_id === p.id)?.number ?? null,
            receiptId: receipts.find((r) => r.payment_id === p.id)?.id ?? null,
          })),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/payments/:id/reversal-requests",
    feature: "fees",
    permission: "reversal.request",
    body: reasonSchema
      .extend({ cashOutcome: z.enum(["returned_to_payer", "kept_to_rerecord"]).optional() })
      .strict(),
    summary: "Ask to cancel a payment, with a reason (FIN-09)",
    handler: async (ctx, { params, body }) => {
      const paymentId = idParam(params);
      const p = await ctx.tx.payments.findUnique({ where: { id: paymentId } });
      if (!p) throw new AppError("NOT_FOUND");
      if (p.status === "reversed") throw new AppError("INVALID_STATE");
      const open = await ctx.tx.paymentReversals.findFirst({
        where: { payment_id: paymentId, status: "requested" },
      });
      if (open) throw new AppError("INVALID_STATE");
      const id = uuidv7();
      await ctx.tx.paymentReversals.create({
        data: {
          id,
          school_id: ctx.school!.id,
          payment_id: paymentId,
          reason: body.reason,
          cash_outcome: body.cashOutcome ?? null,
          requested_by: ctx.user!.id,
        },
      });
      await audit(ctx, {
        action: "reversal.request",
        targetType: "payment",
        targetId: paymentId,
        reason: body.reason,
      });
      return { status: 201, body: { id, status: "requested" } };
    },
  }),
  route({
    method: "post",
    path: "/reversals/:id/approve",
    feature: "fees",
    permission: "reversal.approve",
    body: z.object({ reason: z.string().trim().min(10).max(500).optional() }).strict(),
    summary: "Approve a payment cancellation; never by the person who asked (FIN-09, SOD-01, 12.3)",
    handler: async (ctx, { params, body }) => {
      const id = idParam(params);
      const r = await ctx.tx.paymentReversals.findUnique({ where: { id } });
      if (!r) throw new AppError("NOT_FOUND");
      if (r.status !== "requested") throw new AppError("INVALID_STATE");
      let selfApproved = false;
      if (r.requested_by === ctx.user!.id) {
        selfApproved = await selfApprovalAllowed(
          ctx.tx,
          ctx.school!.settings,
          "reversal.approve",
          ctx.user!.id,
          ctx.services.now(),
        );
        if (!selfApproved) throw new AppError("SELF_APPROVAL");
        if (!body.reason)
          throw new AppError("VALIDATION_FAILED", {
            fields: { reason: "A reason is needed for a one-person approval" },
          });
      }
      const payment = await ctx.tx.payments.findUniqueOrThrow({ where: { id: r.payment_id } });
      const today = isoDay(ctx.services.now());
      // Day placement (12.3): the recorder's open day for the approval date, else their next close.
      const closed = await dayIsClosed(ctx, payment.recorder_id, today);
      await ctx.tx.paymentReversals.update({
        where: { id },
        data: {
          status: "approved",
          approved_by: ctx.user!.id,
          posted_on: dateOnly(today),
          self_approved: selfApproved,
        },
      });
      await ctx.tx.payments.update({ where: { id: payment.id }, data: { status: "reversed" } });
      await ctx.tx.receipts.updateMany({
        where: { payment_id: payment.id, voided_at: null },
        data: { voided_at: ctx.services.now() },
      });
      await remakeReceiptPdf(ctx, payment.id);
      const allocations = await ctx.tx.paymentAllocations.findMany({ where: { payment_id: payment.id } });
      for (const a of allocations) await refreshInvoice(ctx, a.invoice_id);
      await audit(ctx, {
        action: "reversal.approve",
        targetType: "payment",
        targetId: payment.id,
        reason: body.reason ?? r.reason,
        selfApproved,
        diff: { lateCancellation: closed },
      });
      const receipt = await ctx.tx.receipts.findFirst({
        where: { payment_id: payment.id },
        select: { number: true },
      });
      await notifyUsers(ctx, [r.requested_by], {
        kind: "reversal.decided",
        title: `Payment cancellation approved: Receipt ${receipt?.number ?? payment.id.slice(0, 8)}`,
        body: body.reason ?? r.reason,
        link: "/fees/checking",
      });
      return { body: { status: "approved", selfApproved, lateCancellation: closed } };
    },
  }),
  route({
    method: "post",
    path: "/day-closes",
    feature: "fees",
    permission: "day.close",
    body: z
      .object({
        date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        counted: z
          .array(z.object({ currency: z.enum(CURRENCIES), countedMinor: z.number().int().min(0) }).strict())
          .max(2),
        note: z.string().trim().max(500).optional(),
      })
      .strict(),
    summary: "End-of-day count for the signed-in recorder; differences need a note (FIN-14, SOD-03)",
    handler: async (ctx, { body }) => {
      if (await dayIsClosed(ctx, ctx.user!.id, body.date)) throw new AppError("DAY_CLOSED");
      const rows = await ctx.tx.$queryRaw<{ currency: Currency; method: string; expected: bigint }[]>`
        SELECT currency, method::text, sum(amount_minor)::bigint AS expected FROM payments
        WHERE recorder_id = ${ctx.user!.id}::uuid AND received_on = ${body.date}::date AND status <> 'reversed'
        GROUP BY currency, method`;
      const closeId = uuidv7();
      await ctx.tx.dayCloses.create({
        data: {
          id: closeId,
          school_id: ctx.school!.id,
          recorder_id: ctx.user!.id,
          date: dateOnly(body.date),
          note: body.note ?? null,
        },
      });
      let differs = false;
      for (const r of rows) {
        const counted =
          r.method === "cash"
            ? (body.counted.find((c) => c.currency === r.currency)?.countedMinor ?? null)
            : null;
        if (counted !== null && counted !== Number(r.expected)) differs = true;
        await ctx.tx.dayCloseLines.create({
          data: {
            id: uuidv7(),
            school_id: ctx.school!.id,
            close_id: closeId,
            line_kind: "payments",
            currency: r.currency,
            method: r.method as "cash",
            expected_minor: Number(r.expected),
            counted_minor: counted,
          },
        });
      }
      if (differs && !body.note)
        throw new AppError("VALIDATION_FAILED", {
          fields: { note: "The count is different. Please write a note." },
        });
      await audit(ctx, {
        action: "day.close",
        targetType: "day_close",
        targetId: closeId,
        diff: { date: body.date },
      });
      return {
        status: 201,
        body: {
          id: closeId,
          lines: rows.map((r) => ({
            currency: r.currency,
            method: r.method,
            expectedMinor: Number(r.expected),
          })),
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/approvals",
    feature: "core",
    permission: {
      anyOf: [
        "reversal.approve",
        "discount.approve",
        "invoice.void.approve",
        "correction.approve",
        "grades.release",
      ],
    },
    summary: "Everything waiting for approval in one list (13.2, 16.2)",
    handler: async (ctx) => {
      const reversals = await ctx.tx.paymentReversals.findMany({
        where: { status: "requested" },
        orderBy: { created_at: "asc" },
      });
      const payments = await ctx.tx.payments.findMany({
        where: { id: { in: reversals.map((r) => r.payment_id) } },
      });
      const receipts = await ctx.tx.receipts.findMany({
        where: { payment_id: { in: payments.map((p) => p.id) } },
      });
      const discounts = await ctx.tx.discounts.findMany({
        where: { status: "requested" },
        orderBy: { created_at: "asc" },
      });
      const voids = await ctx.tx.invoiceVoidRequests.findMany({
        where: { status: "requested" },
        orderBy: { created_at: "asc" },
      });
      const invoiceIds = [
        ...new Set([...discounts.map((d) => d.invoice_id), ...voids.map((v) => v.invoice_id)]),
      ];
      const invoices = await ctx.tx.invoices.findMany({ where: { id: { in: invoiceIds } } });
      const gradesheets = await ctx.tx.gradesheets.count({ where: { status: "submitted" } });
      return {
        body: {
          gradesheetsWaiting: gradesheets,
          data: [
            ...reversals.map((r) => {
              const p = payments.find((x) => x.id === r.payment_id)!;
              return {
                id: r.id,
                kind: "payment_cancellation",
                reason: r.reason,
                requestedBy: r.requested_by,
                amountMinor: Number(p.amount_minor),
                currency: p.currency,
                label: receipts.find((x) => x.payment_id === p.id)?.number ?? null,
                createdAt: r.created_at,
                mine: r.requested_by === ctx.user!.id,
              };
            }),
            ...discounts.map((d) => {
              const inv = invoices.find((x) => x.id === d.invoice_id)!;
              return {
                id: d.id,
                kind: "fee_reduction",
                reason: d.reason,
                requestedBy: d.requested_by,
                amountMinor: Number(d.amount_minor),
                currency: inv.currency,
                label: inv.number,
                createdAt: d.created_at,
                mine: d.requested_by === ctx.user!.id,
              };
            }),
            ...voids.map((v) => {
              const inv = invoices.find((x) => x.id === v.invoice_id)!;
              return {
                id: v.id,
                kind: "bill_cancellation",
                reason: v.reason,
                requestedBy: v.requested_by,
                amountMinor: Number(inv.balance_minor),
                currency: inv.currency,
                label: inv.number,
                createdAt: v.created_at,
                mine: v.requested_by === ctx.user!.id,
              };
            }),
          ].sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime()),
        },
      };
    },
  }),
];
