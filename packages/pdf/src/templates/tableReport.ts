import { t } from "@educore/shared";
import { documentShell, esc } from "../html.js";
import type { TableReportData } from "../types.js";
import { schoolHead } from "./common.js";

/** A printed table on A4, used by attendance reports. The first column is left-aligned. */
export function renderTableReport(d: TableReportData): string {
  const marked = new Set(d.highlight ?? []);
  const small = d.header.length > 14 ? "font-size:8.5px" : "font-size:10px";
  const body = `<div class="sheet">
${schoolHead(d.school, `${esc(t("pdf.printedOn"))}<br><b>${esc(d.printedOn)}</b>`)}
<h2 class="title">${esc(d.title)}</h2>
${d.subtitle ? `<p style="text-align:center;margin:-4px 0 8px;color:#475569">${esc(d.subtitle)}</p>` : ""}
<table class="grid" style="${small}"><thead><tr>${d.header
    .map((h, i) => `<th${i === 0 ? ' class="subj"' : ""}>${esc(h)}</th>`)
    .join("")}</tr></thead><tbody>${d.rows
    .map(
      (r, ri) =>
        `<tr>${r
          .map((v, ci) => {
            const cls = [ci === 0 ? "subj" : "", marked.has(`${ri}:${ci}`) ? "fail" : ""]
              .filter(Boolean)
              .join(" ");
            return `<td${cls ? ` class="${cls}"` : ""}>${esc(v ?? "")}</td>`;
          })
          .join("")}</tr>`,
    )
    .join("")}</tbody></table>
${d.footnote ? `<p style="font-size:9px;color:#475569;margin-top:6px">${esc(d.footnote)}</p>` : ""}
</div>`;
  return documentShell(d.title, body, {
    size: "A4",
    orientation: d.landscape ? "landscape" : "portrait",
    marginMm: 10,
  });
}
