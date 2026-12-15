// pdf.receipt: build the receipt document for a payment (FIN-07, D21).
import type { PrismaClient } from "@educore/db";
import { renderPdf, renderReceipt } from "@educore/pdf";
import { formatMoney, t } from "@educore/shared";
import { inSchool } from "../tenant.js";

export async function buildReceiptHtml(
  db: PrismaClient,
  data: { schoolId: string; paymentId: string },
): Promise<string> {
  return inSchool(db, data.schoolId, "fees", async (tx) => {
    const p = await tx.payments.findUniqueOrThrow({ where: { id: data.paymentId } });
    const r = await tx.receipts.findUniqueOrThrow({ where: { payment_id: p.id } });
    const s = await tx.students.findUniqueOrThrow({ where: { id: p.student_id } });
    const school = await tx.schools.findUniqueOrThrow({ where: { id: data.schoolId } });
    const recorder = await tx.users.findUnique({ where: { id: p.recorder_id }, select: { full_name: true } });
    const allocations = await tx.paymentAllocations.findMany({ where: { payment_id: p.id } });
    const invoices = await tx.invoices.findMany({
      where: { id: { in: allocations.map((a) => a.invoice_id) } },
    });
    const allocated = allocations.reduce((sum, a) => sum + Number(a.amount_minor), 0);
    const methodWord = {
      cash: "money.methodCash",
      bank_deposit: "money.methodBank",
      mobile_money: "money.methodMobile",
      other: "money.methodOther",
    } as const;
    return renderReceipt({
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
      amount: formatMoney({ amountMinor: Number(p.amount_minor), currency: p.currency }),
      method: t(methodWord[p.method]),
      receivedOn: p.received_on.toISOString().slice(0, 10),
      paidToward: allocations.map((a) => ({
        label: invoices.find((i) => i.id === a.invoice_id)?.number ?? "",
        amount: formatMoney({ amountMinor: Number(a.amount_minor), currency: p.currency }),
      })),
      extraPaid:
        Number(p.amount_minor) > allocated
          ? formatMoney({ amountMinor: Number(p.amount_minor) - allocated, currency: p.currency })
          : null,
      waitingToCheck: p.status === "unverified",
      cancelled: p.status === "reversed",
      recordedBy: recorder?.full_name ?? "",
    });
  });
}

/** Renders the PDF when Playwright's Chromium is installed; otherwise returns null and logs why. */
export async function buildReceiptPdf(
  db: PrismaClient,
  data: { schoolId: string; paymentId: string },
): Promise<Buffer | null> {
  const html = await buildReceiptHtml(db, data);
  try {
    return await renderPdf(html);
  } catch (e) {
    if (/needs Playwright/.test(String((e as Error).message))) return null;
    throw e;
  }
}
