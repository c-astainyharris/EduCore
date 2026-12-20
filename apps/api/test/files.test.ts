// Stored files and download links (spec 15; D67). PDFs are made by the worker's steps, run here
// with the test file store. One test makes a real PDF with Chrome when it is installed.
import { existsSync } from "node:fs";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { renderPdf, SAMPLE_REPORT_CARD } from "@educore/pdf";
import { uuidv7 } from "@educore/shared";
import { LocalFileStore } from "@educore/storage";
import { storeReceiptPdf } from "../../worker/src/processors/receipt.js";
import { storeReportCardPdf } from "../../worker/src/processors/reportCard.js";
import { createApp } from "../src/app.js";
import { adminSql, app, jobs, PHONES, schoolId, signIn, testServices, TODAY } from "./helpers.js";

const FAKE_PDF = Buffer.from("%PDF-1.7\n% EduCore test\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF\n");
const fakeRender = async () => FAKE_PDF;

let school = "";
let receipt = { id: "", payment_id: "", number: "", student_id: "" };
let cardId = "";
let childId = "";

beforeAll(async () => {
  school = await schoolId("SHA");
  // The test parent's child, and one of that child's receipts.
  const [child] = await adminSql<{ student_id: string }>(
    `SELECT sg.student_id FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
     WHERE g.phone = '+231770000050' AND sg.school_id = $1 ORDER BY sg.student_id LIMIT 1`,
    [school],
  );
  childId = child!.student_id;
  let [r] = await adminSql<typeof receipt>(
    `SELECT r.id, r.payment_id, r.number, p.student_id FROM receipts r JOIN payments p ON p.id = r.payment_id
     WHERE r.school_id = $1 AND p.student_id = $2 ORDER BY r.number LIMIT 1`,
    [school, childId],
  );
  if (!r) {
    [r] = await adminSql<typeof receipt>(
      `SELECT r.id, r.payment_id, r.number, p.student_id FROM receipts r JOIN payments p ON p.id = r.payment_id
       WHERE r.school_id = $1 ORDER BY r.number LIMIT 1`,
      [school],
    );
  }
  receipt = r!;
  await adminSql(`UPDATE receipts SET file_id = NULL WHERE id = $1`, [receipt.id]);
  // A released report card for the child, from the sample card.
  const [year] = await adminSql<{ id: string }>(
    `SELECT id FROM academic_years WHERE school_id = $1 AND status = 'current'`,
    [school],
  );
  cardId = uuidv7();
  await adminSql(
    `INSERT INTO report_cards (id, school_id, student_id, scope, scope_id, kind, version, reference, snapshot, released_at, visible_from)
     VALUES ($1, $2, $3, 'year', $4, 'number', 99, $5, $6, $7, $7)`,
    [
      cardId,
      school,
      childId,
      year!.id,
      `SHA-RC-TEST-${cardId.slice(-6)}`,
      JSON.stringify(SAMPLE_REPORT_CARD),
      "2026-12-01T00:00:00Z",
    ],
  );
});

afterAll(async () => {
  await adminSql(`UPDATE receipts SET file_id = NULL WHERE id = $1`, [receipt.id]);
  await adminSql(`DELETE FROM report_cards WHERE id = $1`, [cardId]);
  await adminSql(`DELETE FROM portal_download_logs WHERE document_id = ANY($1::uuid[])`, [
    [receipt.id, cardId],
  ]);
});

const download = async (url: string, at?: Date) => {
  const s = testServices();
  const a = at ? createApp({ ...s, now: () => at }) : app();
  return request(a)
    .get(url)
    .buffer(true)
    .parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    });
};

describe("receipt PDFs (FIN-07)", () => {
  it("before the PDF is made, the answer says so and the worker is asked again", async () => {
    const f = await signIn(PHONES.finance);
    const before = jobs.sent.length;
    const res = await f.get(`/receipts/${receipt.id}/pdf`);
    // 202, not an error: an error would roll back the request to the worker.
    expect(res.status).toBe(202);
    expect(res.body).toEqual({
      ready: false,
      message: "The PDF is still being made. Try again in a minute.",
    });
    expect(jobs.sent.slice(before).map((j) => j.name)).toContain("pdf.receipt");
  });

  it("the worker keeps the PDF; staff get a 5-minute link that downloads it", async () => {
    const out = await storeReceiptPdf(
      testServices().db,
      testServices().files,
      { schoolId: school, paymentId: receipt.payment_id },
      fakeRender,
      TODAY,
    );
    expect(out).toBe("stored");
    expect(
      await storeReceiptPdf(
        testServices().db,
        testServices().files,
        { schoolId: school, paymentId: receipt.payment_id },
        fakeRender,
        TODAY,
      ),
    ).toBe("already_stored");
    const [file] = await adminSql<{
      storage_key: string;
      mime: string;
      size: number;
      sha256: string;
      scan_status: string;
    }>(
      `SELECT f.storage_key, f.mime, f.size, f.sha256, f.scan_status FROM files f JOIN receipts r ON r.file_id = f.id WHERE r.id = $1`,
      [receipt.id],
    );
    // The key names the school and the kind of file, never the student.
    expect(file!.storage_key).toMatch(new RegExp(`^schools/${school}/receipt/2026/[0-9a-f-]{36}\\.pdf$`));
    expect(file).toMatchObject({ mime: "application/pdf", size: FAKE_PDF.length, scan_status: "generated" });

    const f = await signIn(PHONES.finance);
    const res = await f.get(`/receipts/${receipt.id}/pdf`);
    expect(res.status).toBe(200);
    expect(res.body.filename).toBe(`Receipt ${receipt.number}.pdf`);
    expect(res.body.expiresAt).toBe(new Date(TODAY.getTime() + 300_000).toISOString());
    expect(res.body.url).toMatch(/^\/api\/v1\/files\/local\/[\w-]+\.[\w-]+$/);

    // The link needs no session, and downloads with safe headers.
    const got = await download(res.body.url);
    expect(got.status).toBe(200);
    expect(got.body).toEqual(FAKE_PDF);
    expect(got.headers["content-type"]).toBe("application/pdf");
    expect(got.headers["content-disposition"]).toContain(
      `attachment; filename="Receipt ${receipt.number}.pdf"`,
    );
    expect(got.headers["x-content-type-options"]).toBe("nosniff");
    expect(got.headers["cache-control"]).toBe("private, no-store");

    // After 5 minutes the link is dead; a changed link never worked.
    expect((await download(res.body.url, new Date(TODAY.getTime() + 301_000))).status).toBe(404);
    expect((await download(res.body.url.replace(/.$/, (c: string) => (c === "A" ? "B" : "A")))).status).toBe(
      404,
    );
  });

  it("a teacher cannot get a receipt link", async () => {
    const t = await signIn(PHONES.teacherMath);
    expect((await t.get(`/receipts/${receipt.id}/pdf`)).status).toBe(403);
  });

  it("checking the payment makes the receipt again", async () => {
    const s = testServices();
    const [p] = await adminSql<{ status: string }>(`SELECT status::text FROM payments WHERE id = $1`, [
      receipt.payment_id,
    ]);
    expect(p).toBeTruthy();
    // Simulate what the check route does, through the same helper.
    const { withTenant } = await import("@educore/db");
    const { remakeReceiptPdf } = await import("../src/modules/files/links.js");
    await withTenant(s.db, { userId: null, schoolId: school }, (tx) =>
      remakeReceiptPdf({ tx, services: s, school: { id: school } } as never, receipt.payment_id),
    );
    const [r] = await adminSql<{ file_id: string | null }>(`SELECT file_id FROM receipts WHERE id = $1`, [
      receipt.id,
    ]);
    expect(r!.file_id).toBeNull();
    expect(jobs.sent.at(-1)!.name).toBe("pdf.receipt");
    await storeReceiptPdf(
      s.db,
      s.files,
      { schoolId: school, paymentId: receipt.payment_id },
      fakeRender,
      TODAY,
    );
  });

  it("parents get a link for their own child's receipt only; each one is logged", async () => {
    const parent = await signIn(PHONES.parent);
    if (receipt.student_id === childId) {
      const st = await parent.get(`/portal/students/${childId}/statement`);
      expect(st.body.payments.map((p: { receiptId: string }) => p.receiptId)).toContain(receipt.id);
      const res = await parent.get(`/portal/receipts/${receipt.id}/pdf`);
      expect(res.status).toBe(200);
      expect((await download(res.body.url)).body).toEqual(FAKE_PDF);
      const [log] = await adminSql(`SELECT document_kind FROM portal_download_logs WHERE document_id = $1`, [
        receipt.id,
      ]);
      expect(log!.document_kind).toBe("receipt");
    }
    // Another family's receipt is unknown to this parent.
    const [other] = await adminSql<{ id: string }>(
      `SELECT r.id FROM receipts r JOIN payments p ON p.id = r.payment_id WHERE r.school_id = $1 AND p.student_id <> $2 LIMIT 1`,
      [school, childId],
    );
    if (other) expect((await parent.get(`/portal/receipts/${other.id}/pdf`)).status).toBe(404);
  });
});

describe("report card PDFs (D59)", () => {
  it("each version gets its own kept PDF; the principal and the parent get links", async () => {
    const s = testServices();
    expect(await storeReportCardPdf(s.db, s.files, { schoolId: school, cardId }, fakeRender, TODAY)).toBe(
      "stored",
    );
    const p = await signIn(PHONES.principal);
    const staff = await p.get(`/report-cards/${cardId}/pdf`);
    expect(staff.status).toBe(200);
    expect(staff.body.filename).toMatch(/^Report card SHA-RC-TEST-[\w]+ v99\.pdf$/);
    const parent = await signIn(PHONES.parent);
    const res = await parent.get(`/portal/report-cards/${cardId}/pdf`);
    expect(res.status).toBe(200);
    expect((await download(res.body.url)).body).toEqual(FAKE_PDF);
    const [log] = await adminSql(`SELECT document_kind FROM portal_download_logs WHERE document_id = $1`, [
      cardId,
    ]);
    expect(log!.document_kind).toBe("report_card_pdf");
    // A teacher sees no whole-school report cards.
    const t = await signIn(PHONES.teacherScience);
    expect([403, 404]).toContain((await t.get(`/report-cards/${cardId}/pdf`)).status);
  });
});

describe("real PDF", () => {
  const chrome = ["/usr/bin/google-chrome", "/usr/bin/chromium"].some((p) => existsSync(p));
  it.skipIf(!chrome)(
    "the sample report card renders to a real PDF and is accepted as one",
    async () => {
      process.env.PDF_BROWSER_CHANNEL ??= "chrome";
      const { renderReportCard } = await import("@educore/pdf");
      const pdf = await renderPdf(renderReportCard(SAMPLE_REPORT_CARD));
      expect(pdf.subarray(0, 5).toString()).toBe("%PDF-");
      const { detectType } = await import("@educore/storage");
      expect(detectType(pdf)).toBe("pdf");
    },
    60_000,
  );
});

describe("uploads", () => {
  it("an import keeps the uploaded file and the rows-to-fix file", async () => {
    const [imp] = await adminSql<{ file_id: string | null; error_file_id: string | null }>(
      `SELECT file_id, error_file_id FROM imports WHERE school_id = $1 ORDER BY created_at DESC LIMIT 1`,
      [school],
    );
    if (!imp) return; // import.test.ts makes one; runs alone otherwise
    const [f] = await adminSql<{ scan_status: string; mime: string }>(
      `SELECT scan_status, mime FROM files WHERE id = $1`,
      [imp.file_id],
    );
    expect(f).toMatchObject({
      scan_status: "not_scanned",
      mime: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
    });
    expect(testServices().files).toBeInstanceOf(LocalFileStore);
  });
});
