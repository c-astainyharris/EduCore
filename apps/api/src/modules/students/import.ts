// Spreadsheet import of students and parents (spec 9.5, STU-15..17; D65). Download the template,
// upload a filled copy, see every row checked (nothing is written yet), then confirm: only valid
// new rows are written, in batches. Rows match existing students on student number, or on the
// same name and date of birth, so running the same file again adds nobody twice. Cells that look
// like formulas (= + - @) are kept as plain text and made safe in every download.
import ExcelJS from "exceljs";
import { normalisePhone, uuidv7 } from "@educore/shared";
import { z } from "zod";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { tableDownload, toXlsx, type Table } from "../../http/tableExport.js";
import { FileRefused, saveFile } from "@educore/storage";
import { nextCounter, sectionLabels } from "./routes.js";
import { QUEUES } from "../../jobs/queue.js";

export const MAX_BYTES = 5 * 1024 * 1024;
export const MAX_ROWS = 5000;
const BATCH = 250;

/** Template columns, in order. Starred ones are required. */
export const COLUMNS = [
  { key: "number", header: "Student number" },
  { key: "first", header: "First name*" },
  { key: "middle", header: "Middle name" },
  { key: "last", header: "Last name*" },
  { key: "dob", header: "Date of birth*" },
  { key: "sex", header: "Sex*" },
  { key: "class", header: "Class*" },
  { key: "nationality", header: "Nationality" },
  { key: "p1name", header: "Parent 1 name*" },
  { key: "p1rel", header: "Parent 1 relationship*" },
  { key: "p1phone", header: "Parent 1 phone*" },
  { key: "p2name", header: "Parent 2 name" },
  { key: "p2rel", header: "Parent 2 relationship" },
  { key: "p2phone", header: "Parent 2 phone" },
] as const;
type Key = (typeof COLUMNS)[number]["key"];
const LABEL = Object.fromEntries(COLUMNS.map((c) => [c.key, c.header.replace("*", "")])) as Record<
  Key,
  string
>;

export interface ImportRow {
  row: number; // spreadsheet row number
  cells: Partial<Record<Key, string>>;
  status: "new" | "matched" | "error";
  errors: { column: string; message: string }[];
  studentId?: string;
  written?: boolean;
}

// ------------------------------------------------------------------ reading the file

const two = (n: number) => String(n).padStart(2, "0");

/** A cell as text. Dates become day/month/year; formulas are kept as their text, never run (STU-17). */
function cellText(c: ExcelJS.Cell): string {
  const v = c.value as unknown;
  if (v === null || v === undefined) return "";
  if (v instanceof Date) return `${two(v.getUTCDate())}/${two(v.getUTCMonth() + 1)}/${v.getUTCFullYear()}`;
  if (typeof v === "object") {
    const o = v as {
      formula?: string;
      sharedFormula?: string;
      richText?: { text: string }[];
      text?: string;
      result?: unknown;
    };
    if (o.formula || o.sharedFormula) return `=${o.formula ?? o.sharedFormula}`;
    if (o.richText) return o.richText.map((r) => r.text).join("");
    if (o.text) return String(o.text);
    return "";
  }
  return String(v).trim();
}

/** Rows of the first sheet that has the template's header row. */
export async function readWorkbook(
  data: Buffer,
): Promise<{ row: number; cells: Partial<Record<Key, string>> }[]> {
  const wb = new ExcelJS.Workbook();
  try {
    await wb.xlsx.load(data as unknown as ArrayBuffer);
  } catch {
    throw new AppError("VALIDATION_FAILED", {
      fields: { file: "This is not an Excel file. Use the template." },
    });
  }
  for (const ws of wb.worksheets) {
    let headerRow = 0;
    const colOf: Partial<Record<Key, number>> = {};
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      if (headerRow) return;
      const texts = (r.values as unknown[]).map((x) =>
        String(x ?? "")
          .replace("*", "")
          .trim()
          .toLowerCase(),
      );
      if (texts.includes("first name") && texts.includes("last name")) {
        headerRow = n;
        for (const c of COLUMNS) {
          const i = texts.indexOf(LABEL[c.key].toLowerCase());
          if (i > 0) colOf[c.key] = i;
        }
      }
    });
    if (!headerRow) continue;
    const out: { row: number; cells: Partial<Record<Key, string>> }[] = [];
    ws.eachRow({ includeEmpty: false }, (r, n) => {
      if (n <= headerRow) return;
      const cells: Partial<Record<Key, string>> = {};
      for (const c of COLUMNS) if (colOf[c.key]) cells[c.key] = cellText(r.getCell(colOf[c.key]!)).trim();
      if (Object.values(cells).some((v) => v)) out.push({ row: n, cells });
    });
    return out;
  }
  throw new AppError("VALIDATION_FAILED", {
    fields: { file: "No sheet has the template's heading row. Use the template." },
  });
}

// ------------------------------------------------------------------ checking rows

/** day/month/year (or year-month-day) → ISO date, or null. */
export function parseDate(s: string): string | null {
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

export interface CheckContext {
  today: string;
  sections: Map<string, string>; // normalised class label → section id
  numbers: Map<string, string>; // admission number (upper) → student id
  people: Map<string, string>; // first|last|dob → student id
}

export function checkRows(
  raw: { row: number; cells: Partial<Record<Key, string>> }[],
  ctx: CheckContext,
): ImportRow[] {
  const seenNumbers = new Set<string>();
  const seenPeople = new Set<string>();
  return raw.map(({ row, cells }) => {
    const errors: ImportRow["errors"] = [];
    const need = (k: Key) => {
      if (!cells[k]) errors.push({ column: LABEL[k], message: "This box is empty" });
    };
    (["first", "last", "dob", "sex", "class", "p1name", "p1rel", "p1phone"] as Key[]).forEach(need);
    for (const k of ["first", "middle", "last", "nationality", "p1name", "p2name"] as Key[])
      if ((cells[k]?.length ?? 0) > 60)
        errors.push({ column: LABEL[k], message: "Too long: 60 letters at most" });
    let dob: string | null = null;
    if (cells.dob) {
      dob = parseDate(cells.dob);
      if (!dob) errors.push({ column: LABEL.dob, message: "Use day/month/year, for example 14/09/2015" });
      else if (dob >= ctx.today || dob < "1980-01-01")
        errors.push({ column: LABEL.dob, message: "This date of birth cannot be right" });
    }
    if (cells.sex && !/^(f|m|female|male|girl|boy)$/i.test(cells.sex))
      errors.push({ column: LABEL.sex, message: "Write F or M" });
    if (cells.class && !ctx.sections.has(norm(cells.class)))
      errors.push({
        column: LABEL.class,
        message: `No class called "${cells.class}". Use a name from the Classes sheet`,
      });
    for (const p of ["p1phone", "p2phone"] as Key[])
      if (cells[p] && !normalisePhone(cells[p]!))
        errors.push({ column: LABEL[p], message: "Write a phone number like 0770 123 456" });
    if (cells.p2name || cells.p2phone || cells.p2rel) {
      if (!cells.p2name) errors.push({ column: LABEL.p2name, message: "Parent 2 has no name" });
      if (!cells.p2phone) errors.push({ column: LABEL.p2phone, message: "Parent 2 has no phone" });
      if (!cells.p2rel)
        errors.push({ column: LABEL.p2rel, message: "Write how parent 2 is related, like Father" });
    }
    const number = cells.number?.toUpperCase();
    if (number && !/^[A-Z0-9/-]{2,20}$/.test(number))
      errors.push({ column: LABEL.number, message: "Letters, numbers, - and / only, at most 20" });

    // Matching (STU-16): student number first, then same name and date of birth.
    let status: ImportRow["status"] = "new";
    let studentId: string | undefined;
    if (number) {
      if (seenNumbers.has(number))
        errors.push({
          column: LABEL.number,
          message: "This student number is already used higher up in the file",
        });
      seenNumbers.add(number);
      if (ctx.numbers.has(number)) {
        status = "matched";
        studentId = ctx.numbers.get(number);
      }
    }
    if (status === "new" && dob && cells.first && cells.last) {
      const key = nameKey(cells.first, cells.last, dob);
      if (ctx.people.has(key)) {
        status = "matched";
        studentId = ctx.people.get(key);
      } else if (seenPeople.has(key))
        errors.push({
          column: LABEL.first,
          message: "The same name and date of birth is already higher up in the file",
        });
      seenPeople.add(key);
    }
    if (errors.length) status = "error";
    return { row, cells, status, errors, ...(studentId ? { studentId } : {}) };
  });
}

async function checkContext(ctx: RequestCtx): Promise<CheckContext> {
  const live = await ctx.tx.sections.findMany({
    where: { archived_at: null },
    select: { id: true, class_id: true, name: true },
  });
  const labels = await sectionLabels(
    ctx.tx,
    live.map((s) => s.id),
  );
  const classes = await ctx.tx.classes.findMany({ where: { id: { in: live.map((s) => s.class_id) } } });
  const sections = new Map<string, string>();
  for (const s of live) {
    sections.set(norm(labels.get(s.id) ?? ""), s.id);
    const c = classes.find((x) => x.id === s.class_id);
    if (c) sections.set(norm(`${c.name}${s.name}`), s.id); // "Grade 7A" or "Grade 7 A"
  }
  const students = await ctx.tx.students.findMany({
    select: { id: true, admission_number: true, first_name: true, last_name: true, date_of_birth: true },
  });
  return {
    today: isoDay(ctx.services.now()),
    sections,
    numbers: new Map(students.map((s) => [s.admission_number.toUpperCase(), s.id])),
    people: new Map(students.map((s) => [nameKey(s.first_name, s.last_name, isoDay(s.date_of_birth)), s.id])),
  };
}

/** The rows with problems, with a Problem column, as a table for download (STU-17). */
function errorsTable(bad: ImportRow[]): Table {
  return {
    title: "Rows to fix",
    header: ["Row", ...COLUMNS.map((c) => c.header), "Problem"],
    rows: bad.map((r) => [
      r.row,
      ...COLUMNS.map((c) => r.cells[c.key] ?? ""),
      r.errors.map((e) => `${e.column}: ${e.message}`).join("; "),
    ]),
  };
}

// ------------------------------------------------------------------ routes

interface Summary {
  fileName: string;
  rows: ImportRow[];
  next: number; // index of the next row to write
}

function view(id: string, status: string, s: Summary) {
  const count = (st: ImportRow["status"]) => s.rows.filter((r) => r.status === st).length;
  return {
    id,
    status,
    fileName: s.fileName,
    counts: {
      rows: s.rows.length,
      new: count("new"),
      matched: count("matched"),
      error: count("error"),
      written: s.rows.filter((r) => r.written).length,
    },
    errors: s.rows
      .filter((r) => r.status === "error")
      .slice(0, 300)
      .flatMap((r) => r.errors.map((e) => ({ row: r.row, column: e.column, message: e.message }))),
  };
}

async function loadImport(ctx: RequestCtx, id: string) {
  const imp = await ctx.tx.imports.findUnique({ where: { id } });
  if (!imp) throw new AppError("NOT_FOUND");
  return { imp, summary: imp.summary as unknown as Summary };
}

const uploadSchema = z
  .object({
    fileName: z.string().trim().min(1).max(120),
    contentBase64: z
      .string()
      .min(1)
      .max(Math.ceil((MAX_BYTES * 4) / 3) + 8),
  })
  .strict();

export const importRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/imports/template",
    feature: "core",
    permission: "import.run",
    summary: "Download the Excel template, with this school's class names (9.5)",
    handler: async (ctx) => {
      const wb = new ExcelJS.Workbook();
      wb.creator = "EduCore";
      const ws = wb.addWorksheet("Students");
      const head = ws.addRow(COLUMNS.map((c) => c.header));
      head.font = { bold: true };
      ws.columns.forEach((col, i) => {
        col.width = i === 4 ? 16 : 20;
        col.numFmt = "@"; // text, so dates and phone numbers stay as typed
      });
      ws.views = [{ state: "frozen", ySplit: 1 }];
      const help = wb.addWorksheet("How to fill");
      for (const line of [
        "One row per student. Columns with * are needed.",
        "Student number: leave empty and EduCore gives one, or write the number the school already uses.",
        "Date of birth: day/month/year, for example 14/09/2015.",
        "Sex: F or M.",
        "Class: a name from the Classes sheet, for example Grade 7A.",
        "Phone: like 0770 123 456.",
        "Parent 2 is optional. If you fill it, give a name, relationship and phone.",
        "Nothing is saved until you check the preview and confirm.",
      ])
        help.addRow([line]);
      help.getColumn(1).width = 100;
      const classesWs = wb.addWorksheet("Classes");
      classesWs.addRow(["Class names to use"]).font = { bold: true };
      const live = await ctx.tx.sections.findMany({ where: { archived_at: null }, select: { id: true } });
      const labels = [
        ...(
          await sectionLabels(
            ctx.tx,
            live.map((s) => s.id),
          )
        ).values(),
      ].sort((a, b) => a.localeCompare(b, "en", { numeric: true }));
      for (const l of labels) classesWs.addRow([l]);
      classesWs.getColumn(1).width = 30;
      return {
        body: null,
        file: {
          data: Buffer.from(await wb.xlsx.writeBuffer()),
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          filename: "EduCore student import template.xlsx",
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/imports",
    feature: "core",
    permission: "import.run",
    body: uploadSchema,
    summary: "Upload a filled template; every row is checked and nothing is written yet (STU-15)",
    handler: async (ctx, { body }) => {
      const data = Buffer.from(body.contentBase64, "base64");
      if (data.length > MAX_BYTES)
        throw new AppError("IMPORT_TOO_LARGE", { details: { maxBytes: MAX_BYTES } });
      const raw = await readWorkbook(data);
      if (raw.length > MAX_ROWS)
        throw new AppError("IMPORT_TOO_LARGE", { details: { maxRows: MAX_ROWS, rows: raw.length } });
      if (!raw.length)
        throw new AppError("VALIDATION_FAILED", { fields: { file: "The file has no student rows" } });
      const rows = checkRows(raw, await checkContext(ctx));
      const id = uuidv7();
      const summary: Summary = { fileName: body.fileName, rows, next: 0 };
      // Keep the uploaded file and, when rows have problems, the rows-to-fix file (9.5; D67).
      const keep = { schoolId: ctx.school!.id, createdBy: ctx.user!.id, now: ctx.services.now() };
      let upload;
      try {
        upload = await saveFile(ctx.tx, ctx.services.files, {
          ...keep,
          data,
          kind: "import",
          allow: ["xlsx"],
          scan: "not_scanned",
        });
      } catch (e) {
        if (e instanceof FileRefused)
          throw new AppError("VALIDATION_FAILED", {
            fields: { file: "This is not an Excel file. Use the template." },
          });
        throw e;
      }
      const bad = rows.filter((r) => r.status === "error");
      const errorFile = bad.length
        ? await saveFile(ctx.tx, ctx.services.files, {
            ...keep,
            data: await toXlsx(errorsTable(bad), ctx.school!.name),
            kind: "import_errors",
            allow: ["xlsx"],
            scan: "generated",
          })
        : null;
      await ctx.tx.imports.create({
        data: {
          id,
          school_id: ctx.school!.id,
          file_id: upload.id,
          error_file_id: errorFile?.id ?? null,
          status: "checked",
          summary: summary as unknown as object,
          created_by: ctx.user!.id,
        },
      });
      const v = view(id, "checked", summary);
      await audit(ctx, {
        action: "import.check",
        targetType: "import",
        targetId: id,
        diff: { fileName: body.fileName, ...v.counts },
      });
      return { status: 201, body: v };
    },
  }),
  route({
    method: "get",
    path: "/imports/:id",
    feature: "core",
    permission: "import.run",
    summary: "An import's preview: rows that are new, already here, or with problems (STU-15)",
    handler: async (ctx, { params }) => {
      const { imp, summary } = await loadImport(ctx, idParam(params));
      return { body: view(imp.id, imp.status, summary) };
    },
  }),
  route({
    method: "post",
    path: "/imports/:id/confirm",
    feature: "core",
    permission: "import.run",
    summary: "Write the next batch of valid new rows; rows with problems are never written (STU-16, D65)",
    handler: async (ctx, { params }) => {
      const { imp, summary } = await loadImport(ctx, idParam(params));
      if (imp.status === "done") return { body: view(imp.id, imp.status, summary) };

      // For large imports (over 500 rows), use the worker queue
      const totalRows = summary.rows.length;
      const remainingRows = totalRows - summary.next;

      if (remainingRows > 500) {
        // Queue the import for background processing
        const jobId = await ctx.services.jobs.send(
          ctx.tx,
          QUEUES.importRun,
          {
            schoolId: ctx.school!.id,
            importId: imp.id,
            userId: ctx.user!.id,
          },
          { singletonKey: `import:${imp.id}` },
        );

        // Update status to processing
        await ctx.tx.imports.update({
          where: { id: imp.id },
          data: { status: "processing" },
        });

        await audit(ctx, {
          action: "import.queued",
          targetType: "import",
          targetId: imp.id,
          diff: { fileName: summary.fileName, remainingRows },
        });

        return { body: { queued: true, jobId, remainingRows } };
      }

      // For smaller imports, process inline (existing behavior)
      const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
      if (!year) throw new AppError("INVALID_STATE", { details: { reason: "no_current_year" } });
      const check = await checkContext(ctx); // fresh: someone may have added a student since the preview
      const yyyy = isoDay(year.starts_on).slice(0, 4);
      let i = summary.next;
      let done = 0;
      for (; i < summary.rows.length && done < BATCH; i++) {
        const r = summary.rows[i]!;
        if (r.status !== "new" || r.written) continue;
        const c = r.cells as Record<Key, string>;
        const dob = parseDate(c.dob)!;
        const number = c.number?.toUpperCase();
        const already =
          (number && check.numbers.get(number)) || check.people.get(nameKey(c.first, c.last, dob));
        if (already) {
          r.status = "matched";
          r.studentId = already;
          continue;
        }
        const admissionNumber =
          number ||
          `${ctx.school!.code}-${yyyy}-${String(await nextCounter(ctx.tx, ctx.school!.id, "admission", yyyy)).padStart(4, "0")}`;
        const studentId = uuidv7();
        await ctx.tx.students.create({
          data: {
            id: studentId,
            school_id: ctx.school!.id,
            admission_number: admissionNumber,
            first_name: c.first,
            middle_name: c.middle || null,
            last_name: c.last,
            date_of_birth: new Date(`${dob}T00:00:00Z`),
            sex: /^(f|female|girl)$/i.test(c.sex) ? "female" : "male",
            nationality: c.nationality || null,
            created_by: ctx.user!.id,
          },
        });
        const parents = [
          { name: c.p1name, rel: c.p1rel, phone: c.p1phone },
          ...(c.p2name ? [{ name: c.p2name, rel: c.p2rel, phone: c.p2phone }] : []),
        ];
        for (const [k, p] of parents.entries()) {
          const phone = normalisePhone(p.phone)!;
          const existing = await ctx.tx.guardians.findFirst({ where: { phone } });
          const guardianId = existing?.id ?? uuidv7();
          if (!existing)
            await ctx.tx.guardians.create({
              data: {
                id: guardianId,
                school_id: ctx.school!.id,
                full_name: p.name,
                phone,
                created_by: ctx.user!.id,
              },
            });
          await ctx.tx.studentGuardians.create({
            data: {
              id: uuidv7(),
              school_id: ctx.school!.id,
              student_id: studentId,
              guardian_id: guardianId,
              relationship: p.rel,
              is_primary: k === 0,
              // D65: the school's own register; confirmed by the person importing it.
              verified_at: ctx.services.now(),
              verified_by: ctx.user!.id,
              created_by: ctx.user!.id,
            },
          });
        }
        await ctx.tx.enrollments.create({
          data: {
            id: uuidv7(),
            school_id: ctx.school!.id,
            student_id: studentId,
            year_id: year.id,
            section_id: check.sections.get(norm(c.class))!,
            starts_on: year.starts_on,
            created_by: ctx.user!.id,
          },
        });
        check.numbers.set(admissionNumber.toUpperCase(), studentId);
        check.people.set(nameKey(c.first, c.last, dob), studentId);
        r.written = true;
        r.studentId = studentId;
        done++;
      }
      summary.next = i;
      const status = i >= summary.rows.length ? "done" : "importing";
      await ctx.tx.imports.update({
        where: { id: imp.id },
        data: { status, summary: summary as unknown as object },
      });
      const v = view(imp.id, status, summary);
      if (status === "done")
        await audit(ctx, {
          action: "import.confirm",
          targetType: "import",
          targetId: imp.id,
          diff: { fileName: summary.fileName, ...v.counts },
        });
      return { body: v };
    },
  }),
  route({
    method: "get",
    path: "/imports/:id/errors",
    feature: "core",
    permission: "import.run",
    query: z.object({ format: z.enum(["csv", "xlsx"]).default("xlsx") }).strict(),
    summary: "Download the rows with problems, with a Problem column, to fix and upload again (9.5, STU-17)",
    handler: async (ctx, { params, query }) => {
      const { summary } = await loadImport(ctx, idParam(params));
      const bad = summary.rows.filter((r) => r.status === "error");
      return tableDownload(
        ctx,
        errorsTable(bad),
        query.format,
        "import.errors",
        `Rows to fix ${summary.fileName.replace(/\.[^.]+$/, "")}`,
      );
    },
  }),
];
