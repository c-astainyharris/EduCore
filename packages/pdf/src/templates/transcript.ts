// Transcript in the Liberian layout (A4 portrait): one table per year with 1st semester,
// 2nd semester and yearly average, Aggregate and Average, the Statement (promoted to,
// condition in, retained in, not to return), signatures and stamp, then a notes page.
import { columnSummary } from "@educore/calc";
import { t } from "@educore/shared";
import { documentShell, esc } from "../html.js";
import type { TranscriptData } from "../types.js";
import { schoolHead, signatureBlock, stampFooter } from "./common.js";

export function renderTranscript(d: TranscriptData): string {
  const tables = d.years
    .map((y) => {
      const sums = [
        columnSummary(y.subjects.map((s) => s.sem1)),
        columnSummary(y.subjects.map((s) => s.sem2)),
        columnSummary(y.subjects.map((s) => s.year)),
      ];
      return `<table class="grid" style="font-size:12px;margin-bottom:10px"><thead>
<tr><th class="subj" rowspan="2">${esc(t("pdf.subjects").toUpperCase())}</th><th colspan="3">${esc(y.gradeLabel)}</th></tr>
<tr><th>${esc(t("pdf.sem1Short"))}</th><th>${esc(t("pdf.sem2Short"))}</th><th>${esc(t("pdf.yearlyAve"))}</th></tr></thead><tbody>
${y.subjects.map((s) => `<tr><td class="subj">${esc(s.name)}</td><td>${esc(s.sem1 ?? "—")}</td><td>${esc(s.sem2 ?? "—")}</td><td class="ave">${esc(s.year ?? "—")}</td></tr>`).join("")}
<tr class="sum"><td class="subj">${esc(t("pdf.aggregate"))}</td>${sums.map((s) => `<td>${esc(s?.aggregate ?? "")}</td>`).join("")}</tr>
<tr class="sum"><td class="subj">${esc(t("pdf.average"))}</td>${sums.map((s) => `<td>${esc(s?.average ?? "")}</td>`).join("")}</tr>
</tbody></table>`;
    })
    .join("");
  const front = `<div class="sheet page-break">
${schoolHead(d.school, esc(d.reference))}
<h2 class="title" style="text-transform:none">${esc(t("pdf.transcript"))}</h2>
<p style="text-align:center;margin:0 0 8px">${esc(t("pdf.dateIssued"))}: <b>${esc(d.issuedOn)}</b> &nbsp;|&nbsp; ${esc(t("pdf.sex"))}: <b>${esc(d.student.sex)}</b></p>
<div class="meta" style="grid-template-columns:1fr 1fr"><div><span>${esc(t("pdf.name"))}:</span> <b style="text-transform:uppercase">${esc(d.student.name)}</b></div><div><span>${esc(t("pdf.yearEnrolled"))}:</span> <b>${esc(d.student.yearEnrolled)}</b></div><div><span>${esc(t("pdf.nationality"))}:</span> <b style="text-transform:uppercase">${esc(d.student.nationality ?? "")}</b></div><div><span>${esc(t("pdf.reasonForTransfer"))}:</span> <b>${esc(d.student.reasonForTransfer ?? "")}</b></div></div>
${tables}
<div class="box"><div style="text-align:center;font-weight:700;text-decoration:underline;text-transform:uppercase">${esc(t("pdf.statement.title"))}</div>
<div style="display:grid;grid-template-columns:1fr 1fr;gap:4px;margin-top:4px">
<div>${esc(t("pdf.promotedTo"))}: <b>${esc(d.statement.promotedTo ?? "—")}</b></div><div>${esc(t("pdf.conditionIn"))}: <b>${esc(d.statement.conditionIn ?? "—")}</b></div>
<div>${esc(t("pdf.retainedIn"))}: <b>${esc(d.statement.retainedIn ?? "—")}</b></div><div>${esc(t("pdf.notToReturn"))}: <b>${esc(d.statement.notToReturn ?? "—")}</b></div></div></div>
${signatureBlock([
  { label: t("pdf.registrarSignature"), image: d.signatures?.registrar },
  { label: t("pdf.principalSignature"), image: d.signatures?.principal },
])}
${stampFooter(d.issuedOn, d.signatures)}
</div>`;
  const back = `<div class="sheet">
${schoolHead(d.school, "")}
<p style="margin-top:14px">${esc(t("pdf.gradingNote"))}</p>
<p>${esc(t("pdf.certification"))}</p>
${signatureBlock([{ label: t("pdf.registrarSignature") }, { label: t("pdf.principalSignature") }])}
${stampFooter(null, d.signatures)}
<p style="text-align:center;color:#475569;margin-top:16px;border-top:1px solid #e2e8f0;padding-top:6px">${esc(t("pdf.endOfTranscript"))}</p>
</div>`;
  return documentShell(`${t("pdf.transcript")} ${d.student.name}`, front + back, {
    size: "A4",
    orientation: "portrait",
    marginMm: 12,
  });
}
