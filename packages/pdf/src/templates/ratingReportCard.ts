// Nursery and Kindergarten report card (rating grading, 11.5; RES-12): skill areas and items
// with a rating word per period, a key of rating words, attendance, comments, promotion.
import { t } from "@educore/shared";
import { documentShell, esc } from "../html.js";
import type { RatingReportCardData } from "../types.js";
import { schoolHead, signatureBlock, stampFooter } from "./common.js";

export function renderRatingReportCard(d: RatingReportCardData): string {
  const n = d.periodNames.length;
  const body = `<div class="sheet">
${schoolHead(d.school, esc(d.reference))}
<h2 class="title">${esc(t("pdf.ratingReportCard"))}</h2>
<div class="meta"><div><span>${esc(t("pdf.name"))}:</span> <b>${esc(d.student.name)}</b></div><div><span>${esc(t("pdf.grade"))}:</span> <b>${esc(d.student.classLabel)}</b></div><div><span>${esc(t("pdf.schoolYear"))}:</span> <b>${esc(d.student.yearName)}</b></div><div><span>${esc(t("pdf.admissionNo"))}:</span> <b>${esc(d.student.admissionNumber)}</b></div></div>
<table class="grid"><thead><tr><th class="subj">${esc(t("pdf.skillArea"))}</th>${d.periodNames.map((p) => `<th>${esc(p)}</th>`).join("")}</tr></thead><tbody>
${d.areas
  .map(
    (a) =>
      `<tr><td class="subj" colspan="${n + 1}" style="background:#eef4fb;font-weight:700">${esc(a.name)}</td></tr>` +
      a.items
        .map(
          (i) =>
            `<tr><td class="subj">${esc(i.label)}</td>${Array.from({ length: n }, (_, k) => `<td>${esc(i.ratings[k] ?? "—")}</td>`).join("")}</tr>`,
        )
        .join(""),
  )
  .join("\n")}
</tbody></table>
<div class="boxes">
<div class="box"><b>${esc(t("pdf.ratingKey"))}:</b> ${d.scale.map((s) => `${esc(s.code)} = ${esc(s.label)}`).join(" · ")}<br>${esc(t("pdf.daysPresent"))}: <b>${esc(d.daysPresent ?? "—")}</b> · ${esc(t("pdf.daysAbsent"))}: <b>${esc(d.daysAbsent ?? "—")}</b></div>
<div class="box"><b>${esc(t("pdf.teacherComment"))}:</b> ${esc(d.teacherComment ?? "")}<br><b>${esc(t("pdf.principalComment"))}:</b> ${esc(d.principalComment ?? "")}<br>${esc(t("pdf.promotedTo"))}: <b>${esc(d.promotion?.promotedTo ?? "—")}</b></div>
</div>
${signatureBlock([
  { label: t("pdf.classTeacherSignature"), image: d.signatures?.classTeacher },
  { label: t("pdf.principalSignature"), image: d.signatures?.principal },
])}
${stampFooter(d.issuedOn, d.signatures)}
</div>`;
  return documentShell(`${t("pdf.ratingReportCard")} ${d.student.name}`, body, {
    size: "A4",
    orientation: "portrait",
    marginMm: 12,
  });
}
