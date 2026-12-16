// Table downloads (13.3): Excel and CSV built from the same rows the screen shows. Every download
// of a list with personal data is written to data_export_logs. CSV cells that a spreadsheet would
// run as a formula (starting with = + - @ or a tab) get a leading apostrophe.
import ExcelJS from "exceljs";
import { uuidv7 } from "@educore/shared";
import type { RequestCtx, RouteResult } from "./registry.js";

export type Cell = string | number | null;
export interface Table {
  title: string;
  subtitle?: string;
  header: string[];
  rows: Cell[][];
  footnote?: string;
}

const csvCell = (v: Cell): string => {
  if (v === null) return "";
  let s = String(v);
  if (typeof v === "string" && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function toCsv(t: Table): Buffer {
  const lines = [t.header, ...t.rows].map((r) => r.map(csvCell).join(","));
  return Buffer.from(`\uFEFF${lines.join("\r\n")}\r\n`, "utf8"); // BOM so Excel reads names with accents
}

export async function toXlsx(t: Table, schoolName: string): Promise<Buffer> {
  const wb = new ExcelJS.Workbook();
  wb.creator = "EduCore";
  const ws = wb.addWorksheet(t.title.slice(0, 31).replace(/[\\/?*[\]:]/g, " "), {
    pageSetup: {
      orientation: t.header.length > 10 ? "landscape" : "portrait",
      paperSize: 9,
      fitToPage: true,
      fitToWidth: 1,
      fitToHeight: 0,
    },
  });
  ws.addRow([`${schoolName} · ${t.title}`]).font = { bold: true, size: 13 };
  if (t.subtitle) ws.addRow([t.subtitle]);
  ws.addRow([]);
  const head = ws.addRow(t.header);
  head.font = { bold: true };
  head.eachCell((c) => {
    c.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFE2E8F0" } };
    c.alignment = { horizontal: "center", vertical: "middle", wrapText: true };
  });
  for (const r of t.rows) ws.addRow(r.map((v) => (v === null ? "" : v)));
  ws.columns.forEach((col, i) => {
    col.width = i === 0 ? 28 : Math.max(6, Math.min(18, String(t.header[i] ?? "").length + 2));
  });
  ws.views = [{ state: "frozen", xSplit: 1, ySplit: head.number }];
  if (t.footnote) {
    ws.addRow([]);
    ws.addRow([t.footnote]);
  }
  return Buffer.from(await wb.xlsx.writeBuffer());
}

/** Build the download and log it (personal data leaves the system). */
export async function tableDownload(
  ctx: RequestCtx,
  t: Table,
  format: "xlsx" | "csv",
  what: string,
  filename: string,
): Promise<RouteResult> {
  await ctx.tx.dataExportLogs.create({
    data: {
      id: uuidv7(),
      school_id: ctx.school!.id,
      who: ctx.user!.id,
      what,
      rows: t.rows.length,
      created_by: ctx.user!.id,
    },
  });
  return format === "csv"
    ? {
        body: null,
        file: { data: toCsv(t), contentType: "text/csv; charset=utf-8", filename: `${filename}.csv` },
      }
    : {
        body: null,
        file: {
          data: await toXlsx(t, ctx.school!.name),
          contentType: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
          filename: `${filename}.xlsx`,
        },
      };
}
