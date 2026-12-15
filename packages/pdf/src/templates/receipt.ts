import { t } from "@educore/shared";
import { documentShell, esc } from "../html.js";
import type { ReceiptData } from "../types.js";
import { schoolHead } from "./common.js";

export function renderReceipt(d: ReceiptData): string {
  const body = `<div class="sheet" style="max-width:520px">
${schoolHead(d.school, `${esc(t("pdf.receiptNo"))}<br><b>${esc(d.receiptNumber)}</b>`)}
<h2 class="title">${esc(t("pdf.receipt"))}${d.cancelled ? ` — ${esc(t("status.reversed"))}` : ""}</h2>
<table class="grid"><tbody>
<tr><td class="subj">${esc(t("pdf.receivedFrom"))}</td><td class="subj"><b>${esc(d.studentName)}</b> (${esc(d.admissionNumber)})</td></tr>
<tr><td class="subj">${esc(t("pdf.amountPaid"))}</td><td class="subj"><b>${esc(d.amount)}</b> · ${esc(d.method)} · ${esc(d.receivedOn)}</td></tr>
${d.paidToward.map((p) => `<tr><td class="subj">${esc(t("pdf.paidToward"))}</td><td class="subj">${esc(p.label)}: ${esc(p.amount)}</td></tr>`).join("")}
${d.extraPaid ? `<tr><td class="subj">${esc(t("money.extraPaid"))}</td><td class="subj">${esc(d.extraPaid)}</td></tr>` : ""}
<tr><td class="subj">${esc(t("pdf.recordedBy"))}</td><td class="subj">${esc(d.recordedBy)}</td></tr>
</tbody></table>
${d.waitingToCheck ? `<p class="fail">${esc(t("pdf.waitingToCheck"))}</p>` : ""}
</div>`;
  return documentShell(`${t("pdf.receipt")} ${d.receiptNumber}`, body, {
    size: "A4",
    orientation: "portrait",
    marginMm: 12,
  });
}
