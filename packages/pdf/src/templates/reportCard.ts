// Number-grading report card in the Liberian layout (A4 landscape): six periods with an exam
// and an average per semester, the yearly average, then Aggregate, Average, Rank, Conduct,
// Progress, Days Absent and Days Present. Grades below the pass mark print in red.
import { columnSummary } from "@educore/calc";
import { t } from "@educore/shared";
import { documentShell, esc } from "../html.js";
import type { ReportCardData } from "../types.js";
import { schoolHead, signatureBlock, stampFooter } from "./common.js";

/** Column order on Liberian report cards. */
export function subjectColumns(s: ReportCardData["subjects"][number]): (number | null)[] {
  const p = (i: number) => s.periods[i] ?? null;
  return [
    p(0),
    p(1),
    p(2),
    s.exams[0] ?? null,
    s.semesterAverages[0] ?? null,
    p(3),
    p(4),
    p(5),
    s.exams[1] ?? null,
    s.semesterAverages[1] ?? null,
    s.yearAverage,
  ];
}

export function renderReportCard(d: ReportCardData): string {
  const AVE_COLS = new Set([4, 9, 10]);
  const cols = d.subjects.map(subjectColumns);
  const summaries = Array.from({ length: 11 }, (_, i) => columnSummary(cols.map((c) => c[i] ?? null)));
  const cell = (v: number | null, i: number, transfer = false) => {
    const cls = [AVE_COLS.has(i) ? "ave" : "", v !== null && v < d.passMark ? "fail" : ""]
      .filter(Boolean)
      .join(" ");
    const text = v === null ? t("grades.noGrade") : `${v}${transfer ? ` ${t("grades.transferMark")}` : ""}`;
    return `<td class="${cls}">${esc(text)}</td>`;
  };
  const row = (label: string, values: (string | number | null | undefined)[]) =>
    `<tr class="sum"><td class="subj">${esc(label)}</td>${Array.from({ length: 11 }, (_, i) => `<td>${esc(values[i] ?? "")}</td>`).join("")}</tr>`;
  const periodHeads = (from: number) =>
    [from, from + 1, from + 2]
      .map((n) => `<th>${["1st", "2nd", "3rd", "4th", "5th", "6th"][n - 1]}</th>`)
      .join("");

  const body = `<div class="sheet">
${schoolHead(d.school, `${d.statusBadge ? `<span class="badge">${esc(d.statusBadge)}</span><br>` : ""}${esc(d.reference)}${d.replaced ? `<br><b>${esc(t("pdf.replaced"))}</b>` : ""}`)}
<h2 class="title">${esc(t("pdf.reportCard"))}</h2>
<div class="meta"><div><span>${esc(t("pdf.name"))}:</span> <b>${esc(d.student.name)}</b></div><div><span>${esc(t("pdf.grade"))}:</span> <b>${esc(d.student.classLabel)}</b></div><div><span>${esc(t("pdf.schoolYear"))}:</span> <b>${esc(d.student.yearName)}</b></div><div><span>${esc(t("pdf.admissionNo"))}:</span> <b>${esc(d.student.admissionNumber)}</b></div></div>
<table class="grid"><thead>
<tr><th class="subj" rowspan="2">${esc(t("pdf.subject").toUpperCase())}</th><th colspan="5">${esc(t("pdf.semester1").toUpperCase())}</th><th colspan="5">${esc(t("pdf.semester2").toUpperCase())}</th><th rowspan="2">${esc(t("pdf.yearlyAve"))}</th></tr>
<tr>${periodHeads(1)}<th>${esc(t("pdf.exam"))}</th><th>${esc(t("pdf.ave"))}</th>${periodHeads(4)}<th>${esc(t("pdf.exam"))}</th><th>${esc(t("pdf.ave"))}</th></tr>
</thead><tbody>
${d.subjects.map((s, si) => `<tr><td class="subj">${esc(s.name)}</td>${cols[si]!.map((v, i) => cell(v, i, i < 3 ? s.transferPeriods?.includes(i) : i >= 5 && i <= 7 ? s.transferPeriods?.includes(i - 2) : false)).join("")}</tr>`).join("\n")}
${row(
  t("pdf.aggregate"),
  summaries.map((s) => s?.aggregate ?? ""),
)}
${row(
  t("pdf.average"),
  summaries.map((s) => s?.average ?? ""),
)}
${d.rank ? row(t("pdf.rank"), d.rank) : ""}
${d.conduct ? row(t("pdf.conduct"), d.conduct) : ""}
${d.progress ? row(t("pdf.progress"), d.progress) : ""}
${d.daysAbsent ? row(t("pdf.daysAbsent"), d.daysAbsent) : ""}
${d.daysPresent ? row(t("pdf.daysPresent"), d.daysPresent) : ""}
</tbody></table>
${
  d.teacherComment || d.principalComment
    ? `<div class="boxes">${d.teacherComment ? `<div class="box"><b>${esc(t("pdf.teacherRemark"))}:</b> ${esc(d.teacherComment)}</div>` : ""}${d.principalComment ? `<div class="box"><b>${esc(t("pdf.principalRemark"))}:</b> ${esc(d.principalComment)}</div>` : ""}</div>`
    : ""
}
<div class="boxes">
<div class="box"><b>${esc(t("pdf.legendTitle"))}</b><br>${esc(t("pdf.legendPerfect", { passMark: d.passMark }))}<br><span class="fail">${esc(t("pdf.legendRed"))}</span>${d.conduct || d.progress ? `<br><b>${esc(t("pdf.conductKey"))}:</b> ${d.conductKey.map((k) => `${esc(k.code)} = ${esc(k.label)}`).join(" · ")}` : ""}</div>
<div class="box"><b>${esc(t("pdf.promotionStatement"))}:</b><br>${esc(t("pdf.promotedTo"))}: <b>${esc(d.promotion?.promotedTo ?? "—")}</b><br>${esc(t("pdf.conditionIn"))}: <b>${esc(d.promotion?.conditionIn ?? "—")}</b> &nbsp;|&nbsp; ${esc(t("pdf.retainedIn"))}: <b>${esc(d.promotion?.retainedIn ?? "—")}</b></div>
</div>
${signatureBlock([
  { label: t("pdf.classTeacherSignature"), image: d.signatures?.classTeacher },
  { label: t("pdf.registrarSignature"), image: d.signatures?.registrar },
  { label: t("pdf.principalSignature"), image: d.signatures?.principal },
])}
${stampFooter(d.issuedOn, d.signatures)}
</div>`;
  return documentShell(`${t("pdf.reportCard")} ${d.student.name}`, body, {
    size: "A4",
    orientation: "landscape",
    marginMm: 10,
  });
}
