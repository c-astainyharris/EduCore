// Finance approvals and reports (spec 12/13: FIN-11 fee reductions, FIN-12 bill cancellations,
// FIN-09 rejection, FIN-14 day-close history, FIN-15 arrears ageing, 13.3 collections).
// Request → approve mirrors payment reversals; SOD-01 self-approval is enforced the same way.
import { z } from "zod";
import { ageBucket, canReduce } from "@educore/calc";
import {
  CURRENCIES,
  discountCreateSchema,
  formatMoney,
  isoDate,
  reasonSchema,
  uuid,
  uuidv7,
  type Currency,
} from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { dateOnly, idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { selfApprovalAllowed } from "../approvals/eligibility.js";
import { notifyUsers } from "../notifications/notify.js";
import { refreshInvoice } from "./routes.js";

const approveBody = z.object({ reason: z.string().trim().min(10).max(500).optional() }).strict();

async function openInvoice(ctx: RequestCtx, id: string) {
  const inv = await ctx.tx.invoices.findUnique({ where: { id } });
  if (!inv) throw new AppError("NOT_FOUND");
  if (inv.status === "void") throw new AppError("INVALID_STATE", { details: { reason: "bill_void" } });
  return inv;
}

/** SOD-01: the person who asked cannot decide, unless the school runs single-approver mode. */
async function decideGuard(
  ctx: RequestCtx,
  permission: "discount.approve" | "invoice.void.approve" | "reversal.approve",
  requestedBy: string,
  reason: string | undefined,
): Promise<boolean> {
  if (requestedBy !== ctx.user!.id) return false;
  const allowed = await selfApprovalAllowed(
    ctx.tx,
    ctx.school!.settings,
    permission,
    ctx.user!.id,
    ctx.services.now(),
  );
  if (!allowed) throw new AppError("SELF_APPROVAL");
  if (!reason)
    throw new AppError("VALIDATION_FAILED", {
      fields: { reason: "A reason is needed for a one-person approval" },
    });
  return true;
}

async function rejectRequest(
  ctx: RequestCtx,
  kind: "discount" | "void" | "reversal",
  id: string,
  reason: string,
) {
  const action =
    kind === "discount" ? "discount.reject" : kind === "void" ? "invoice_void.reject" : "reversal.reject";
  const targetType = kind === "discount" ? "discount" : kind === "void" ? "invoice_void_request" : "payment";
  let requestedBy: string;
  let label: string;
  let link: string;
  if (kind === "discount") {
    const r = await ctx.tx.discounts.findUnique({ where: { id } });
    if (!r) throw new AppError("NOT_FOUND");
    if (r.status !== "requested") throw new AppError("INVALID_STATE");
    requestedBy = r.requested_by;
    const inv = await ctx.tx.invoices.findUniqueOrThrow({ where: { id: r.invoice_id } });
    label = `Bill ${inv.number}`;
    link = `/fees?invoice=${inv.id}`;
    await ctx.tx.discounts.update({ where: { id }, data: { status: "rejected", approved_by: ctx.user!.id } });
    await audit(ctx, { action, targetType, targetId: id, reason });
  } else if (kind === "void") {
    const r = await ctx.tx.invoiceVoidRequests.findUnique({ where: { id } });
    if (!r) throw new AppError("NOT_FOUND");
    if (r.status !== "requested") throw new AppError("INVALID_STATE");
    requestedBy = r.requested_by;
    const inv = await ctx.tx.invoices.findUniqueOrThrow({ where: { id: r.invoice_id } });
    label = `Bill ${inv.number}`;
    link = `/fees?invoice=${inv.id}`;
    await ctx.tx.invoiceVoidRequests.update({
      where: { id },
      data: { status: "rejected", approved_by: ctx.user!.id },
    });
    await audit(ctx, { action, targetType, targetId: r.invoice_id, reason });
  } else {
    const r = await ctx.tx.paymentReversals.findUnique({ where: { id } });
    if (!r) throw new AppError("NOT_FOUND");
    if (r.status !== "requested") throw new AppError("INVALID_STATE");
    requestedBy = r.requested_by;
    const receipt = await ctx.tx.receipts.findFirst({
      where: { payment_id: r.payment_id },
      select: { number: true },
    });
    label = `Receipt ${receipt?.number ?? r.payment_id.slice(0, 8)}`;
    link = "/fees/checking";
    await ctx.tx.paymentReversals.update({
      where: { id },
      data: { status: "rejected", approved_by: ctx.user!.id },
    });
    await audit(ctx, { action, targetType, targetId: r.payment_id, reason });
  }
  const titles = {
    discount: "Fee reduction",
    void: "Bill cancellation",
    reversal: "Payment cancellation",
  } as const;
  await notifyUsers(ctx, [requestedBy], {
    kind: `${kind}.decided`,
    title: `${titles[kind]} refused: ${label}`,
    body: reason,
    link,
  });
  return { body: { status: "rejected" } };
}

export const financeExtrasRoutes: RouteDef[] = [
  // ---- Fee reductions (FIN-11) ----
  route({
    method: "post",
    path: "/invoices/:id/discounts",
    feature: "fees",
    permission: "discount.request",
    body: discountCreateSchema,
    summary: "Ask to reduce what a bill charges; never more than what is still owed (FIN-11)",
    handler: async (ctx, { params, body }) => {
      const inv = await openInvoice(ctx, idParam(params));
      if (!canReduce(Number(inv.balance_minor), body.amountMinor))
        throw new AppError("VALIDATION_FAILED", {
          fields: { amountMinor: "The reduction must be more than zero and no more than the balance" },
        });
      if (
        await ctx.tx.discounts.findFirst({
          where: { invoice_id: inv.id, status: "requested" },
        })
      )
        throw new AppError("INVALID_STATE", { details: { reason: "already_requested" } });
      const id = uuidv7();
      await ctx.tx.discounts.create({
        data: {
          id,
          school_id: ctx.school!.id,
          invoice_id: inv.id,
          amount_minor: body.amountMinor,
          reason: body.reason,
          requested_by: ctx.user!.id,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, {
        action: "discount.request",
        targetType: "invoice",
        targetId: inv.id,
        reason: body.reason,
        diff: { amountMinor: body.amountMinor },
      });
      return { status: 201, body: { id, status: "requested" } };
    },
  }),
  route({
    method: "post",
    path: "/discounts/:id/approve",
    feature: "fees",
    permission: "discount.approve",
    body: approveBody,
    summary: "Approve a fee reduction; the balance drops and the bill may become paid (FIN-11, SOD-01)",
    handler: async (ctx, { params, body }) => {
      const id = idParam(params);
      const d = await ctx.tx.discounts.findUnique({ where: { id } });
      if (!d) throw new AppError("NOT_FOUND");
      if (d.status !== "requested") throw new AppError("INVALID_STATE");
      const selfApproved = await decideGuard(ctx, "discount.approve", d.requested_by, body.reason);
      const inv = await ctx.tx.invoices.findUniqueOrThrow({ where: { id: d.invoice_id } });
      if (inv.status === "void") throw new AppError("INVALID_STATE", { details: { reason: "bill_void" } });
      await ctx.tx.discounts.update({
        where: { id },
        data: { status: "approved", approved_by: ctx.user!.id, self_approved: selfApproved },
      });
      await refreshInvoice(ctx, inv.id);
      await audit(ctx, {
        action: "discount.approve",
        targetType: "invoice",
        targetId: inv.id,
        reason: body.reason ?? d.reason,
        selfApproved,
        diff: { amountMinor: Number(d.amount_minor) },
      });
      await notifyUsers(ctx, [d.requested_by], {
        kind: "discount.decided",
        title: `Fee reduction approved: Bill ${inv.number} (−${formatMoney({ amountMinor: Number(d.amount_minor), currency: inv.currency })})`,
        body: body.reason ?? d.reason,
        link: `/fees?invoice=${inv.id}`,
      });
      return { body: { status: "approved", selfApproved } };
    },
  }),
  route({
    method: "post",
    path: "/discounts/:id/reject",
    feature: "fees",
    permission: "discount.approve",
    body: reasonSchema,
    summary: "Say no to a fee reduction, with a reason the requester can read",
    handler: async (ctx, { params, body }) => rejectRequest(ctx, "discount", idParam(params), body.reason),
  }),
  route({
    method: "post",
    path: "/reversals/:id/reject",
    feature: "fees",
    permission: "reversal.approve",
    body: reasonSchema,
    summary: "Say no to a payment cancellation, with a reason",
    handler: async (ctx, { params, body }) => rejectRequest(ctx, "reversal", idParam(params), body.reason),
  }),

  // ---- Bill cancellations (FIN-12) ----
  route({
    method: "post",
    path: "/invoices/:id/void-requests",
    feature: "fees",
    permission: "invoice.void.request",
    body: reasonSchema,
    summary:
      "Ask to cancel a bill; a bill with money paid on it must have the payments cancelled first (FIN-12)",
    handler: async (ctx, { params, body }) => {
      const inv = await openInvoice(ctx, idParam(params));
      const allocs = await ctx.tx.paymentAllocations.findMany({
        where: { invoice_id: inv.id },
        select: { payment_id: true },
      });
      const paidOn = await ctx.tx.payments.count({
        where: { id: { in: allocs.map((a) => a.payment_id) }, status: { not: "reversed" } },
      });
      if (paidOn) throw new AppError("INVALID_STATE", { details: { reason: "has_payments" } });
      if (await ctx.tx.invoiceVoidRequests.findFirst({ where: { invoice_id: inv.id, status: "requested" } }))
        throw new AppError("INVALID_STATE", { details: { reason: "already_requested" } });
      const id = uuidv7();
      await ctx.tx.invoiceVoidRequests.create({
        data: {
          id,
          school_id: ctx.school!.id,
          invoice_id: inv.id,
          reason: body.reason,
          requested_by: ctx.user!.id,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, {
        action: "invoice_void.request",
        targetType: "invoice",
        targetId: inv.id,
        reason: body.reason,
      });
      return { status: 201, body: { id, status: "requested" } };
    },
  }),
  route({
    method: "post",
    path: "/invoice-void-requests/:id/approve",
    feature: "fees",
    permission: "invoice.void.approve",
    body: approveBody,
    summary: "Approve a bill cancellation; the bill leaves every statement and total (FIN-12, SOD-01)",
    handler: async (ctx, { params, body }) => {
      const id = idParam(params);
      const v = await ctx.tx.invoiceVoidRequests.findUnique({ where: { id } });
      if (!v) throw new AppError("NOT_FOUND");
      if (v.status !== "requested") throw new AppError("INVALID_STATE");
      const selfApproved = await decideGuard(ctx, "invoice.void.approve", v.requested_by, body.reason);
      const inv = await ctx.tx.invoices.findUniqueOrThrow({ where: { id: v.invoice_id } });
      if (inv.status === "void") throw new AppError("INVALID_STATE", { details: { reason: "bill_void" } });
      // A bill that is gone cannot still carry a pending reduction; close those requests too.
      await ctx.tx.discounts.updateMany({
        where: { invoice_id: inv.id, status: "requested" },
        data: { status: "rejected", approved_by: ctx.user!.id },
      });
      await ctx.tx.invoices.update({ where: { id: inv.id }, data: { status: "void" } });
      await refreshInvoice(ctx, inv.id);
      await ctx.tx.invoiceVoidRequests.update({
        where: { id },
        data: { status: "approved", approved_by: ctx.user!.id, self_approved: selfApproved },
      });
      await audit(ctx, {
        action: "invoice_void.approve",
        targetType: "invoice",
        targetId: inv.id,
        reason: body.reason ?? v.reason,
        selfApproved,
      });
      await notifyUsers(ctx, [v.requested_by], {
        kind: "void.decided",
        title: `Bill cancellation approved: Bill ${inv.number}`,
        body: body.reason ?? v.reason,
        link: `/fees?invoice=${inv.id}`,
      });
      return { body: { status: "approved", selfApproved } };
    },
  }),
  route({
    method: "post",
    path: "/invoice-void-requests/:id/reject",
    feature: "fees",
    permission: "invoice.void.approve",
    body: reasonSchema,
    summary: "Say no to a bill cancellation, with a reason",
    handler: async (ctx, { params, body }) => rejectRequest(ctx, "void", idParam(params), body.reason),
  }),

  // ---- Reports (FIN-14 history, FIN-15 ageing, 13.3 collections) ----
  route({
    method: "get",
    path: "/finance/arrears",
    feature: "fees",
    permission: "finance.read",
    query: z.object({ classId: uuid.optional(), currency: z.enum(CURRENCIES).optional() }).strict(),
    summary: "Money owed, by class and by how long each bill is past due (FIN-15)",
    handler: async (ctx, { query }) => {
      const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
      const invoices = await ctx.tx.invoices.findMany({
        where: {
          status: { in: ["issued", "partly_paid"] },
          balance_minor: { gt: 0 },
          ...(query.currency ? { currency: query.currency } : {}),
        },
        select: {
          id: true,
          student_id: true,
          year_id: true,
          currency: true,
          due_on: true,
          balance_minor: true,
        },
      });
      const studentIds = [...new Set(invoices.map((i) => i.student_id))];
      const enrollments = year
        ? await ctx.tx.enrollments.findMany({
            where: { student_id: { in: studentIds }, status: "active" },
            select: { student_id: true, year_id: true, section_id: true },
          })
        : [];
      const sections = await ctx.tx.sections.findMany({
        where: { id: { in: [...new Set(enrollments.map((e) => e.section_id))] } },
        select: { id: true, class_id: true },
      });
      const classes = await ctx.tx.classes.findMany({
        where: { id: { in: [...new Set(sections.map((s) => s.class_id))] } },
        select: { id: true, name: true },
      });
      const classOf = (studentId: string, yearId: string) => {
        // Prefer the class the student was in for the bill's own year, else the current year.
        const e =
          enrollments.find((x) => x.student_id === studentId && x.year_id === yearId) ??
          enrollments.find((x) => x.student_id === studentId && x.year_id === year?.id);
        const cls = e && classes.find((c) => c.id === sections.find((s) => s.id === e.section_id)?.class_id);
        return cls ? { id: cls.id, name: cls.name } : null;
      };
      const today = isoDay(ctx.services.now());
      const groups = new Map<
        string,
        {
          classId: string | null;
          className: string | null;
          currency: Currency;
          students: Set<string>;
          bills: number;
          buckets: Record<"0-30" | "31-60" | "61-90" | "90+", number>;
        }
      >();
      for (const inv of invoices) {
        const cls = classOf(inv.student_id, inv.year_id);
        if (query.classId && cls?.id !== query.classId) continue;
        const key = `${cls?.id ?? "none"}|${inv.currency}`;
        let g = groups.get(key);
        if (!g) {
          g = {
            classId: cls?.id ?? null,
            className: cls?.name ?? null,
            currency: inv.currency,
            students: new Set(),
            bills: 0,
            buckets: { "0-30": 0, "31-60": 0, "61-90": 0, "90+": 0 },
          };
          groups.set(key, g);
        }
        g.students.add(inv.student_id);
        g.bills += 1;
        g.buckets[ageBucket(isoDay(inv.due_on), today)] += Number(inv.balance_minor);
      }
      return {
        body: {
          asOf: today,
          data: [...groups.values()]
            .map((g) => ({
              classId: g.classId,
              className: g.className,
              currency: g.currency,
              students: g.students.size,
              bills: g.bills,
              notYetDueMinor: g.buckets["0-30"],
              days31to60Minor: g.buckets["31-60"],
              days61to90Minor: g.buckets["61-90"],
              over90Minor: g.buckets["90+"],
              totalMinor: g.buckets["0-30"] + g.buckets["31-60"] + g.buckets["61-90"] + g.buckets["90+"],
            }))
            .sort((a, b) => a.className?.localeCompare(b.className ?? "") ?? 0),
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/finance/collections",
    feature: "fees",
    permission: "finance.read",
    query: z
      .object({ from: isoDate.optional(), to: isoDate.optional() })
      .strict()
      .refine((q) => !q.from || !q.to || q.from <= q.to, { message: "from must be before to" }),
    summary: "Money collected, by day, method and currency; cancelled payments are left out (13.3)",
    handler: async (ctx, { query }) => {
      const today = isoDay(ctx.services.now());
      const from = query.from ?? isoDay(new Date(ctx.services.now().getTime() - 30 * 86_400_000));
      const to = query.to ?? today;
      const payments = await ctx.tx.payments.findMany({
        where: {
          status: { not: "reversed" },
          received_on: { gte: dateOnly(from), lte: dateOnly(to) },
        },
        select: { received_on: true, method: true, currency: true, amount_minor: true },
      });
      const groups = new Map<
        string,
        { date: string; method: string; currency: Currency; count: number; totalMinor: number }
      >();
      for (const p of payments) {
        const date = isoDay(p.received_on);
        const key = `${date}|${p.method}|${p.currency}`;
        const g = groups.get(key) ?? {
          date,
          method: p.method,
          currency: p.currency,
          count: 0,
          totalMinor: 0,
        };
        g.count += 1;
        g.totalMinor += Number(p.amount_minor);
        groups.set(key, g);
      }
      return {
        body: {
          from,
          to,
          data: [...groups.values()].sort(
            (a, b) => b.date.localeCompare(a.date) || a.method.localeCompare(b.method),
          ),
        },
      };
    },
  }),
  route({
    method: "get",
    path: "/day-closes",
    feature: "fees",
    permission: { anyOf: ["day.close", "finance.read"] },
    summary: "End-of-day count history: who closed, what was expected and counted (FIN-14)",
    handler: async (ctx) => {
      const closes = await ctx.tx.dayCloses.findMany({
        orderBy: [{ date: "desc" }, { closed_at: "desc" }],
        take: 200,
      });
      const lines = await ctx.tx.dayCloseLines.findMany({
        where: { close_id: { in: closes.map((c) => c.id) } },
      });
      const members = await ctx.tx.schoolMemberships.findMany({
        where: { user_id: { in: [...new Set(closes.map((c) => c.recorder_id))] }, status: "active" },
        select: { user_id: true, display_name: true },
      });
      return {
        body: {
          data: closes.map((c) => ({
            id: c.id,
            date: isoDay(c.date),
            recorderName: members.find((m) => m.user_id === c.recorder_id)?.display_name ?? "",
            note: c.note,
            closedAt: c.closed_at,
            lines: lines
              .filter((l) => l.close_id === c.id)
              .map((l) => ({
                lineKind: l.line_kind,
                currency: l.currency,
                method: l.method,
                expectedMinor: Number(l.expected_minor),
                countedMinor: l.counted_minor === null ? null : Number(l.counted_minor),
                differenceMinor:
                  l.counted_minor === null ? null : Number(l.counted_minor) - Number(l.expected_minor),
              })),
          })),
        },
      };
    },
  }),
];
