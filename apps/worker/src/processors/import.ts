// Spreadsheet import worker processor (D65).
// Processes student imports in the background for large spreadsheets.
// Matches the full validation and matching logic from apps/api/src/modules/students/import.ts
import type { PrismaClient, Tx } from "@educore/db";
import { normalisePhone, uuidv7 } from "@educore/shared";

export interface ImportRunJob {
  schoolId: string;
  importId: string;
  userId: string;
}

type Key = "number" | "first" | "middle" | "last" | "dob" | "sex" | "class" | "nationality" | "p1name" | "p1rel" | "p1phone" | "p2name" | "p2rel" | "p2phone";

interface ImportRow {
  row: number;
  cells: Partial<Record<Key, string>>;
  status: "new" | "matched" | "error";
  errors: { column: string; message: string }[];
  studentId?: string;
  written?: boolean;
}

interface Summary {
  fileName: string;
  rows: ImportRow[];
  next: number;
}

const two = (n: number) => String(n).padStart(2, "0");

function parseDate(s: string): string | null {
  let d: number, m: number, y: number;
  const dmy = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{4})$/.exec(s);
  const ymd = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (dmy) [d, m, y] = [Number(dmy[1]), Number(dmy[2]), Number(dmy[3])];
  else if (ymd) [y, m, d] = [Number(ymd[1]), Number(ymd[2]), Number(ymd[3])];
  else return null;
  const iso = `${y}-${two(m)}-${two(d)}`;
  const t = new Date(`${iso}T00:00:00Z`);
  return t.getUTCMonth() + 1 === m && t.getUTCDate() === d ? iso : null;
}

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, "");
const nameKey = (first: string, last: string, dob: string) =>
  `${first.trim().toLowerCase()}|${last.trim().toLowerCase()}|${dob}`;

async function getSectionLabels(db: PrismaClient, sectionIds: string[]): Promise<Map<string, string>> {
  const sections = await db.sections.findMany({
    where: { id: { in: sectionIds } },
    select: { id: true, class_id: true, name: true },
  });
  const classes = await db.classes.findMany({
    where: { id: { in: sections.map((s) => s.class_id) } },
    select: { id: true, name: true },
  });
  const labels = new Map<string, string>();
  for (const s of sections) {
    const c = classes.find((x) => x.id === s.class_id);
    labels.set(s.id, c ? `${c.name}${s.name}` : s.name);
  }
  return labels;
}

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

export async function processImportRun(
  db: PrismaClient,
  job: ImportRunJob,
): Promise<{ processed: number; created: number; updated: number; errors: number }> {
  const { schoolId, importId, userId } = job;

  const importRecord = await db.imports.findFirst({
    where: { id: importId, school_id: schoolId },
  });
  if (!importRecord) {
    throw new Error(`Import ${importId} not found`);
  }

  const summary = importRecord.summary as unknown as Summary;
  const rows = summary.rows.slice(summary.next);

  let processed = 0;
  let created = 0;
  let updated = 0;
  let errors = 0;

  const year = await db.academicYears.findFirst({ where: { school_id: schoolId, status: "current" } });
  if (!year) {
    throw new Error("No current academic year found");
  }

  const school = await db.schools.findFirst({ where: { id: schoolId } });
  if (!school) {
    throw new Error("School not found");
  }

  const live = await db.sections.findMany({
    where: { school_id: schoolId, archived_at: null },
    select: { id: true, class_id: true, name: true },
  });
  const sectionLabelsMap = await getSectionLabels(db, live.map((s) => s.id));
  const classes = await db.classes.findMany({
    where: { id: { in: live.map((s) => s.class_id) } },
    select: { id: true, name: true },
  });
  const sections = new Map<string, string>();
  for (const s of live) {
    sections.set(norm(sectionLabelsMap.get(s.id) ?? ""), s.id);
    const c = classes.find((x) => x.id === s.class_id);
    if (c) sections.set(norm(`${c.name}${s.name}`), s.id);
  }

  const students = await db.students.findMany({
    where: { school_id: schoolId },
    select: { id: true, admission_number: true, first_name: true, last_name: true, date_of_birth: true },
  });
  const numbers = new Map(students.map((s) => [s.admission_number.toUpperCase(), s.id]));
  const people = new Map(students.map((s) => [nameKey(s.first_name, s.last_name, s.date_of_birth.toISOString().slice(0, 10)), s.id]));

  const BATCH = 250;
  for (let i = 0; i < rows.length; i += BATCH) {
    const batch = rows.slice(i, i + BATCH);

    await db.$transaction(async (tx) => {
      for (const row of batch) {
        processed++;
        const c = row.cells as Record<Key, string>;

        if (row.status === "error" || row.written) {
          if (row.status === "error") errors++;
          continue;
        }

        if (row.studentId) {
          updated++;
          row.written = true;
          continue;
        }

        const dob = parseDate(c.dob ?? "");
        if (!dob) {
          errors++;
          continue;
        }

        const number = c.number?.toUpperCase();
        const already = (number && numbers.get(number)) || people.get(nameKey(c.first ?? "", c.last ?? "", dob));
        if (already) {
          row.status = "matched";
          row.studentId = already;
          updated++;
          continue;
        }

        const yyyy = year.starts_on.toISOString().slice(0, 4);
        const admissionNumber =
          number ||
          `${school.code}-${yyyy}-${String(await nextCounter(tx, schoolId, "admission", yyyy)).padStart(4, "0")}`;
        const studentId = uuidv7();

        await tx.students.create({
          data: {
            id: studentId,
            school_id: schoolId,
            admission_number: admissionNumber,
            first_name: c.first ?? "",
            middle_name: c.middle || null,
            last_name: c.last ?? "",
            date_of_birth: new Date(`${dob}T00:00:00Z`),
            sex: /^(f|female|girl)$/i.test(c.sex ?? "") ? "female" : "male",
            nationality: c.nationality || null,
            created_by: userId,
          },
        });

        const parents = [
          { name: c.p1name ?? "", rel: c.p1rel ?? "", phone: c.p1phone ?? "" },
          ...(c.p2name ? [{ name: c.p2name, rel: c.p2rel ?? "", phone: c.p2phone ?? "" }] : []),
        ];

        for (const [k, p] of parents.entries()) {
          if (!p.name || !p.phone) continue;
          const phone = normalisePhone(p.phone);
          if (!phone) continue;
          const existing = await tx.guardians.findFirst({ where: { phone } });
          const guardianId = existing?.id ?? uuidv7();
          if (!existing) {
            await tx.guardians.create({
              data: {
                id: guardianId,
                school_id: schoolId,
                full_name: p.name,
                phone,
                created_by: userId,
              },
            });
          }
          await tx.studentGuardians.create({
            data: {
              id: uuidv7(),
              school_id: schoolId,
              student_id: studentId,
              guardian_id: guardianId,
              relationship: p.rel,
              is_primary: k === 0,
              verified_at: new Date(),
              verified_by: userId,
              created_by: userId,
            },
          });
        }

        const sectionId = sections.get(norm(c.class ?? ""));
        if (sectionId) {
          await tx.enrollments.create({
            data: {
              id: uuidv7(),
              school_id: schoolId,
              student_id: studentId,
              year_id: year.id,
              section_id: sectionId,
              starts_on: year.starts_on,
              created_by: userId,
            },
          });
        }

        numbers.set(admissionNumber.toUpperCase(), studentId);
        people.set(nameKey(c.first ?? "", c.last ?? "", dob), studentId);
        row.written = true;
        row.studentId = studentId;
        created++;
      }
    });
  }

  summary.next = summary.rows.length;
  await db.imports.update({
    where: { id: importId },
    data: {
      status: "done",
      summary: summary as unknown as object,
    },
  });

  return { processed, created, updated, errors };
}
