// Bulk bill generation worker processor (D55).
// Processes fee structure billing in the background for large classes/levels.
import type { PrismaClient, Tx } from "@educore/db";
import { uuidv7 } from "@educore/shared";

export interface BillsBulkJob {
  schoolId: string;
  feeStructureId: string;
  sectionId?: string;
  userId: string;
}

/** Gap-free per-school counter for worker jobs (A4). */
async function nextCounter(
  tx: Tx,
  schoolId: string,
  kind: "admission" | "invoice" | "receipt" | "report_card",
  scopeKey: string,
): Promise<number> {
  const rows = await tx.$queryRaw<{ value: number }[]>`
    INSERT INTO document_counters (school_id, kind, scope_key, next_value) VALUES (${schoolId}::uuid, ${kind}::counter_kind, ${scopeKey}, 2)
    ON CONFLICT (school_id, kind, scope_key) DO UPDATE SET next_value = document_counters.next_value + 1
    RETURNING next_value - 1 AS value`;
  return Number(rows[0]!.value);
}

export async function processBillsBulk(
  db: PrismaClient,
  job: BillsBulkJob,
): Promise<{ created: number; skipped: number; totalMinor: number; currency: string }> {
  const { schoolId, feeStructureId, sectionId, userId } = job;

  // Fetch the fee structure
  const structure = await db.feeStructures.findFirst({
    where: { id: feeStructureId, school_id: schoolId },
  });
  if (!structure) {
    throw new Error(`Fee structure ${feeStructureId} not found`);
  }

  // Fetch fee items
  const items = await db.feeItems.findMany({
    where: { structure_id: feeStructureId },
    orderBy: { due_on: "asc" },
  });
  if (!items.length) {
    throw new Error(`Fee structure ${feeStructureId} has no items`);
  }

  // Get covered students
  const classIds = structure.class_id
    ? [structure.class_id]
    : (await db.classes.findMany({ where: { level_id: structure.level_id! }, select: { id: true } })).map(
        (c) => c.id,
      );

  const sections = await db.sections.findMany({
    where: { class_id: { in: classIds }, ...(sectionId ? { id: sectionId } : {}) },
    select: { id: true },
  });

  const enr = await db.enrollments.findMany({
    where: { year_id: structure.year_id, status: "active", section_id: { in: sections.map((s) => s.id) } },
    select: { student_id: true },
  });

  const studentIds = [...new Set(enr.map((e) => e.student_id))];

  // Check which students already have bills from this structure
  const already = new Set(
    (
      await db.invoices.findMany({
        where: { fee_structure_id: feeStructureId, status: { not: "void" }, student_id: { in: studentIds } },
        select: { student_id: true },
      })
    ).map((i) => i.student_id),
  );

  // Get current year for invoice numbering
  const year = await db.academicYears.findFirst({ where: { id: structure.year_id } });
  if (!year) {
    throw new Error(`Year ${structure.year_id} not found`);
  }

  // Generate bills in a transaction
  const lines = items.map((i) => ({ name: i.name, amountMinor: Number(i.amount_minor) }));
  let created = 0;
  let totalMinor = 0;

  await db.$transaction(async (tx) => {
    for (const studentId of studentIds) {
      if (already.has(studentId)) continue;

      // Get next invoice number
      const prefix = "INV";
      const scope = String(year.starts_on.getUTCFullYear());
      const n = await nextCounter(tx, schoolId, "invoice", scope);
      const number = `${prefix}-${scope}-${String(n).padStart(5, "0")}`;

      const total = lines.reduce((s, l) => s + l.amountMinor, 0);
      const id = uuidv7();

      await tx.invoices.create({
        data: {
          id,
          school_id: schoolId,
          number,
          student_id: studentId,
          year_id: structure.year_id,
          fee_structure_id: feeStructureId,
          currency: structure.currency,
          issued_on: new Date().toISOString().slice(0, 10),
          due_on: items[0]!.due_on.toISOString().slice(0, 10),
          total_minor: total,
          balance_minor: total,
          created_by: userId,
        },
      });

      await tx.invoiceItems.createMany({
        data: lines.map((l) => ({
          id: uuidv7(),
          school_id: schoolId,
          invoice_id: id,
          name: l.name,
          amount_minor: l.amountMinor,
          created_by: userId,
        })),
      });

      created++;
      totalMinor += total;
    }
  });

  return { created, skipped: already.size, totalMinor, currency: structure.currency };
}
