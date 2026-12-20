// pdf.report-cards: keep a PDF of each report card version (D59, D67). The card is drawn from
// its saved snapshot, so the PDF shows exactly what was released, even if grades change later.
import type { PrismaClient } from "@educore/db";
import { renderPdf, renderReportCard, type ReportCardData } from "@educore/pdf";
import { saveFile, type FileStore } from "@educore/storage";
import { inSchool } from "../tenant.js";
import type { Render } from "./receipt.js";

export async function storeReportCardPdf(
  db: PrismaClient,
  store: FileStore,
  data: { schoolId: string; cardId: string },
  render: Render = renderPdf,
  now = new Date(),
): Promise<"stored" | "already_stored" | "no_browser"> {
  const card = await inSchool(db, data.schoolId, "report_cards", (tx) =>
    tx.reportCards.findUniqueOrThrow({ where: { id: data.cardId } }),
  );
  if (card.file_id) return "already_stored";
  let pdf: Buffer;
  try {
    pdf = await render(
      renderReportCard({ ...(card.snapshot as unknown as ReportCardData), replaced: false }),
    );
  } catch (e) {
    if (/needs Playwright/.test(String((e as Error).message))) return "no_browser";
    throw e;
  }
  return inSchool(db, data.schoolId, "report_cards", async (tx) => {
    const again = await tx.reportCards.findUniqueOrThrow({ where: { id: card.id } });
    if (again.file_id) return "already_stored" as const;
    const f = await saveFile(tx, store, {
      schoolId: data.schoolId,
      data: pdf,
      kind: "report_card",
      allow: ["pdf"],
      scan: "generated",
      createdBy: null,
      now,
    });
    await tx.reportCards.update({ where: { id: card.id }, data: { file_id: f.id } });
    return "stored" as const;
  });
}
