// export.run (EXP-01): build the school's full data export as a ZIP of CSV files, one per
// table, inside the tenant transaction. Only allowlisted tables are read; credentials,
// sessions and other schools' rows can never be in it (RLS plus the list itself).
// The finished ZIP is kept as a generated file; the requester downloads it once (EXP-02).
import JSZip from "jszip";
import { withTenant, type PrismaClient, type Tx } from "@educore/db";
import { saveFile, type FileStore } from "@educore/storage";

/** How long a ready export stays downloadable (EXP-02). */
export const EXPORT_HOURS = 24;

/**
 * Every school table the export carries, as file name → table name. Tables that hold
 * credentials or live sessions are deliberately absent. `filter` is appended as the
 * WHERE clause for the few tables without row-level security (schools, users,
 * support_grants); every other table is already tenant-scoped by RLS.
 */
const T = (file: string, table: string, filter?: string) => ({ file, table, filter });
const TABLES = [
  T("academic-years", "academic_years"),
  T("admissions", "admissions"),
  T("announcements", "announcements"),
  T("assessment-scores", "assessment_scores"),
  T("assessments", "assessments"),
  T("attendance-records", "attendance_records"),
  T("attendance-sessions", "attendance_sessions"),
  T("audit-logs", "audit_logs"),
  T("calendar-days-off", "calendar_days_off"),
  T("class-subjects", "class_subjects"),
  T("classes", "classes"),
  T("comments", "comments"),
  T("consent-records", "consent_records"),
  T("corrections", "corrections"),
  T("data-export-logs", "data_export_logs"),
  T("data-exports", "data_exports"),
  T("day-close-lines", "day_close_lines"),
  T("day-closes", "day_closes"),
  T("delegations", "delegations"),
  T("discounts", "discounts"),
  T("document-counters", "document_counters"),
  T("enrollments", "enrollments"),
  T("fee-items", "fee_items"),
  T("fee-structures", "fee_structures"),
  T("files", "files"),
  T("grading-schemes", "grading_schemes"),
  T("gradesheets", "gradesheets"),
  T("gradesheet-events", "gradesheet_events"),
  T("gradesheet-ratings", "gradesheet_ratings"),
  T("guardians", "guardians"),
  T("imports", "imports"),
  T("invoice-items", "invoice_items"),
  T("invoice-void-requests", "invoice_void_requests"),
  T("invoices", "invoices"),
  T("levels", "levels"),
  T("marking-periods", "marking_periods"),
  T("membership-roles", "membership_roles"),
  T("notices", "notices"),
  T("payment-allocations", "payment_allocations"),
  T("payment-reversals", "payment_reversals"),
  T("payments", "payments"),
  T("portal-download-logs", "portal_download_logs"),
  T("portal-invites", "portal_invites"),
  T("promotion-decisions", "promotion_decisions"),
  T("receipts", "receipts"),
  T("report-cards", "report_cards"),
  T("roles", "roles"),
  T("school-branding", "school_branding"),
  T("school-memberships", "school_memberships"),
  T("school-role-labels", "school_role_labels"),
  // No RLS on these three: pin them to this school / its members explicitly.
  T("schools", "schools", "id = $1"),
  T("sections", "sections"),
  T("semesters", "semesters"),
  T("sms-message-events", "sms_message_events"),
  T("sms-messages", "sms_messages"),
  T("sms-provider-refs", "sms_provider_refs"),
  T("student-documents", "student_documents"),
  T("student-guardians", "student_guardians"),
  T("student-period-marks", "student_period_marks"),
  T("student-results", "student_results"),
  T("student-transfers-out", "student_transfers_out"),
  T("students", "students"),
  T("subjects", "subjects"),
  T("summer-school-results", "summer_school_results"),
  T("support-grants", "support_grants", "school_id = $1"),
  T("teacher-assignments", "teacher_assignments"),
  T("transfer-grades", "transfer_grades"),
  T("users", "users"),
  T("year-starts", "year_starts"),
];

/** Columns of `users` safe to export: never the password hash, MFA secret or lockout state. */
const USER_COLUMNS = [
  "id",
  "phone",
  "email",
  "student_number",
  "full_name",
  "status",
  "mfa_enabled",
  "is_super_admin",
  "created_at",
  "updated_at",
];

interface Column {
  table_name: string;
  column_name: string;
  ordinal_position: number;
}

const csvCell = (v: unknown): string => {
  if (v === null || v === undefined) return "";
  let s: string;
  if (v instanceof Date) s = v.toISOString();
  else if (typeof v === "bigint") s = v.toString();
  else if (typeof v === "object") s = JSON.stringify(v);
  else s = String(v);
  // Same guard as every spreadsheet download: a cell a spreadsheet would run as a
  // formula gets a leading apostrophe (D63).
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

function rowsToCsv(columns: string[], rows: Record<string, unknown>[]): Buffer {
  const lines = [columns, ...rows.map((r) => columns.map((c) => r[c]))].map((r) =>
    r.map(csvCell).join(","),
  );
  return Buffer.from(`\uFEFF${lines.join("\r\n")}\r\n`, "utf8");
}

async function columnsOf(tx: Tx, tables: string[]): Promise<Map<string, string[]>> {
  const rows = await tx.$queryRaw<Column[]>`
    SELECT table_name, column_name, ordinal_position
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ANY(${tables})
    ORDER BY table_name, ordinal_position`;
  const out = new Map<string, string[]>();
  for (const r of rows) {
    const list = out.get(r.table_name) ?? [];
    list.push(r.column_name);
    out.set(r.table_name, list);
  }
  return out;
}

/** users has no school column and no RLS: only members of this school, safe columns only. */
const USERS_SQL = `SELECT DISTINCT ${USER_COLUMNS.map((c) => `u."${c}"`).join(", ")}
  FROM users u
  JOIN school_memberships m ON m.user_id = u.id AND m.school_id = $1`;

/** Reads every allowlisted table and returns file name → CSV bytes. */
export async function exportTables(tx: Tx, schoolId: string): Promise<Map<string, Buffer>> {
  const cols = await columnsOf(
    tx,
    TABLES.map((t) => t.table).filter((t) => t !== "users"),
  );
  const out = new Map<string, Buffer>();
  for (const { file, table, filter } of TABLES) {
    let rows: Record<string, unknown>[];
    if (table === "users") {
      rows = (await tx.$queryRawUnsafe(USERS_SQL, schoolId)) as Record<string, unknown>[];
    } else {
      const where = filter ? ` WHERE ${filter}` : "";
      const args = filter ? [schoolId] : [];
      rows = (await tx.$queryRawUnsafe(`SELECT * FROM "${table}"${where}`, ...args)) as Record<
        string,
        unknown
      >[];
    }
    const columns =
      table === "users"
        ? USER_COLUMNS
        : (cols.get(table) ?? []).filter((c) => c !== "password_hash" && c !== "mfa_secret_enc");
    out.set(file, rowsToCsv(columns, rows));
  }
  return out;
}

export type ExportOutcome = "stored" | "missing" | "already_ready" | "failed";

/**
 * export.run: build the ZIP and mark the request ready (or failed with the reason).
 * Runs inside the tenant transaction with a longer timeout than a request (EXPORT_TX_MS).
 */
export async function buildDataExport(
  db: PrismaClient,
  store: FileStore,
  data: { schoolId: string; exportId: string },
  now = new Date(),
): Promise<ExportOutcome> {
  const TX_MS = 300_000;
  try {
    return await withTenant(
      db,
      { userId: null, schoolId: data.schoolId },
      async (tx) => {
        const school = await tx.schools.findUnique({ where: { id: data.schoolId } });
        if (!school || school.status !== "active") return "missing" as const;
        const exp = await tx.dataExports.findUnique({ where: { id: data.exportId } });
        if (!exp || exp.school_id !== data.schoolId) return "missing" as const;
        if (exp.status === "ready" && exp.file_id) return "already_ready" as const;

        const tables = await exportTables(tx, data.schoolId);
        const zip = new JSZip();
        zip.file(
          "README.txt",
          [
            `EduCore data export`,
            `School: ${school.name} (${school.code})`,
            `Made: ${now.toISOString()}`,
            ``,
            `One CSV file per table, UTF-8 with a byte-order mark.`,
            `Files (documents, photos) are listed in files.csv by name only;`,
            `their bytes are not inside this ZIP.`,
            `The users.csv file never holds passwords or security-app secrets.`,
          ].join("\r\n"),
        );
        for (const [name, csv] of tables) zip.file(`${name}.csv`, csv);
        const bytes = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });

        const f = await saveFile(tx, store, {
          schoolId: data.schoolId,
          data: bytes,
          kind: "data_export",
          allow: ["zip"],
          scan: "generated",
          createdBy: exp.requested_by,
          now,
        });
        await tx.dataExports.update({
          where: { id: exp.id },
          data: {
            status: "ready",
            file_id: f.id,
            expires_at: new Date(now.getTime() + EXPORT_HOURS * 3600_000),
            error: null,
          },
        });
        return "stored" as const;
      },
      { timeoutMs: TX_MS },
    );
  } catch (e) {
    // Mark the request failed so the screen can say so; the person can ask again.
    await withTenant(db, { userId: null, schoolId: data.schoolId }, async (tx) => {
      await tx.dataExports.updateMany({
        where: { id: data.exportId, status: { not: "ready" } },
        data: { status: "failed", error: String((e as Error).message ?? e).slice(0, 300) },
      });
    }).catch(() => undefined);
    return "failed";
  }
}
