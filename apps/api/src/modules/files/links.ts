// Download links for stored files (spec 15: "downloads via 5-minute signed URLs issued after a
// permission check"; D67). Every route checks permission first, then hands out a link; the link
// itself carries no session. The PDFs are made by the worker; until then the answer is
// 202 { ready: false } and the job is asked for again. (Not an error: an error would roll back
// the request, and the job request with it.)
import express, { type Request, type Response, type Router } from "express";
import { t } from "@educore/shared";
import { LINK_SECONDS, LocalFileStore, safeFilename, type FileType } from "@educore/storage";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { QUEUES } from "../../jobs/queue.js";
import type { Services } from "../../services.js";
import { requireWholeSchool } from "../grades/reportCards.js";

export interface FileLink {
  ready: true;
  url: string;
  expiresAt: string;
  filename: string;
}
export interface NotReady {
  ready: false;
  message: string;
}
export type LinkAnswer = FileLink | NotReady;

const notReady = (): NotReady => ({ ready: false, message: t("files.notReady") });

/** 200 with the link, or 202 while the PDF is being made. */
export const linkResult = (a: LinkAnswer) => ({ status: a.ready ? 200 : 202, body: a });

const TYPE_OF: Record<string, FileType> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpeg",
  "image/png": "png",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": "xlsx",
  "application/zip": "zip",
};

/** A 5-minute link for a file of this school. Call only after the permission check. */
export async function fileLink(ctx: RequestCtx, fileId: string, name: string): Promise<FileLink> {
  const f = await ctx.tx.files.findUnique({ where: { id: fileId } });
  if (!f) throw new AppError("NOT_FOUND");
  const now = ctx.services.now();
  const filename = safeFilename(name, TYPE_OF[f.mime] ?? "pdf");
  const url = await ctx.services.files.link(f.storage_key, { filename, mime: f.mime }, now);
  return {
    ready: true,
    url,
    expiresAt: new Date(now.getTime() + LINK_SECONDS * 1000).toISOString(),
    filename,
  };
}

/** A receipt by its own id; its PDF link, or FILE_NOT_READY after asking the worker again. */
export async function receiptLink(
  ctx: RequestCtx,
  receiptId: string,
  studentIds?: string[],
): Promise<LinkAnswer> {
  const r = await ctx.tx.receipts.findUnique({ where: { id: receiptId } });
  if (!r) throw new AppError("NOT_FOUND");
  if (studentIds) {
    const p = await ctx.tx.payments.findUnique({ where: { id: r.payment_id }, select: { student_id: true } });
    if (!p || !studentIds.includes(p.student_id)) throw new AppError("NOT_FOUND");
  }
  if (!r.file_id) {
    await ctx.services.jobs.send(
      ctx.tx,
      QUEUES.pdfReceipt,
      { schoolId: ctx.school!.id, paymentId: r.payment_id },
      { singletonKey: `receipt:${r.payment_id}` },
    );
    return notReady();
  }
  return fileLink(ctx, r.file_id, `Receipt ${r.number}`);
}

/**
 * The payment changed (checked, or reversed), so the kept receipt PDF is out of date: drop it
 * from the receipt and ask the worker for a new one. The old file stays in `files` as history.
 */
export async function remakeReceiptPdf(ctx: RequestCtx, paymentId: string) {
  const n = await ctx.tx.receipts.updateMany({ where: { payment_id: paymentId }, data: { file_id: null } });
  if (n.count)
    await ctx.services.jobs.send(
      ctx.tx,
      QUEUES.pdfReceipt,
      { schoolId: ctx.school!.id, paymentId },
      { singletonKey: `receipt:${paymentId}:${ctx.services.now().getTime()}` },
    );
}

/** A report card version's PDF link, or FILE_NOT_READY after asking the worker again. */
export async function reportCardLink(ctx: RequestCtx, cardId: string): Promise<LinkAnswer> {
  const c = await ctx.tx.reportCards.findUnique({ where: { id: cardId } });
  if (!c) throw new AppError("NOT_FOUND");
  if (!c.file_id) {
    await ctx.services.jobs.send(
      ctx.tx,
      QUEUES.pdfReportCards,
      { schoolId: ctx.school!.id, cardId: c.id },
      { singletonKey: `card:${c.id}` },
    );
    return notReady();
  }
  return fileLink(ctx, c.file_id, `Report card ${c.reference} v${c.version}`);
}

export const fileRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/receipts/:id/pdf",
    feature: "fees",
    permission: { anyOf: ["finance.read", "payment.record"] },
    summary: "A 5-minute download link for the receipt PDF (FIN-07, D67)",
    handler: async (ctx, { params }) => linkResult(await receiptLink(ctx, idParam(params))),
  }),
  route({
    method: "get",
    path: "/report-cards/:id/pdf",
    feature: "report_cards",
    permission: "report.read",
    summary: "A 5-minute download link for one report card version's PDF (D59, D67)",
    handler: async (ctx, { params }) => {
      requireWholeSchool(ctx);
      return linkResult(await reportCardLink(ctx, idParam(params)));
    },
  }),
];

/**
 * GET /api/v1/files/local/<token>: serves a file from the local store when the signed token is
 * good and not expired. Only for STORAGE_DRIVER local; with s3 the link goes to the bucket.
 */
export function localFileDownloads(services: Services): Router {
  const r = express.Router();
  r.get("/:token", async (req: Request, res: Response) => {
    const store = services.files;
    const opened =
      store instanceof LocalFileStore ? store.open(String(req.params.token), services.now()) : null;
    if (!opened || !(store instanceof LocalFileStore)) return void res.status(404).json({ ok: false });
    try {
      const data = await store.get(opened.key);
      res
        .status(200)
        .set({
          "Content-Type": opened.mime,
          "Content-Disposition": LocalFileStore.disposition(opened.filename),
          "Cache-Control": "private, no-store",
          "X-Content-Type-Options": "nosniff",
          "Content-Security-Policy": "default-src 'none'; sandbox",
        })
        .send(data);
    } catch {
      res.status(404).json({ ok: false });
    }
  });
  return r;
}
