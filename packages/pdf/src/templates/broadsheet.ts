import { t } from "@educore/shared";
import { documentShell, esc } from "../html.js";
import type { BroadsheetData } from "../types.js";
import { schoolHead } from "./common.js";

/** Grade list for a whole class on A4 landscape (RES-07). Marks below the pass mark are red and bold. */
export function renderBroadsheet(d: BroadsheetData): string {
  const head = `<tr><th>#</th><th class="subj">${esc(t("pdf.student"))}</th>${d.subjects
    .map((s) => `<th title="${esc(s.name)}">${esc(s.code)}</th>`)
    .join("")}<th>${esc(t("pdf.aggregate"))}</th><th>${esc(t("pdf.average"))}</th>${
    d.ranked ? `<th>${esc(t("pdf.position"))}</th>` : ""
  }</tr>`;
  const rows = d.rows
    .map(
      (r, i) =>
        `<tr><td>${i + 1}</td><td class="subj">${esc(r.name)}${r.left ? ` <i>(${esc(t("pdf.left"))})</i>` : ""}<br><small>${esc(r.admissionNumber)}</small></td>${r.marks
          .map((m) =>
            typeof m === "number" && m < d.passMark ? `<td class="fail">${m}</td>` : `<td>${esc(m)}</td>`,
          )
          .join("")}<td class="ave">${r.aggregate ?? ""}</td><td class="ave">${esc(r.average ?? "")}</td>${
          d.ranked ? `<td>${r.position ?? ""}</td>` : ""
        }</tr>`,
    )
    .join("");
  const key = d.subjects.map((s) => `${esc(s.code)} = ${esc(s.name)}`).join(" · ");
  const body = `<div class="sheet">
${schoolHead(d.school, `${esc(d.yearName)}<br><b>${esc(d.scopeName)}</b>`)}
<h2 class="title">${esc(t("pdf.broadsheet"))} — ${esc(d.classLabel)}</h2>
<table class="grid" style="font-size:10px"><thead>${head}</thead><tbody>${rows}</tbody></table>
<p style="font-size:9px;color:#475569;margin-top:6px">${key}<br>${esc(
    t("pdf.broadsheetKey", { mark: d.passMark }),
  )}<br>${esc(t("pdf.printedOn"))}: ${esc(d.printedOn)}</p>
</div>`;
  return documentShell(`${t("pdf.broadsheet")} ${d.classLabel} ${d.scopeName}`, body, {
    size: "A4",
    orientation: "landscape",
    marginMm: 10,
  });
}
