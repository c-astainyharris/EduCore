// Sign-in slips for parents and students (PRT-04): four to an A4 page, cut along the dashed lines
// and send home. Each slip carries a one-time code, so the page is printed straight after the
// codes are made and is never kept on the server.
import { t } from "@educore/shared";
import { documentShell, esc } from "../html.js";
import type { SignInSlipsData } from "../types.js";

const SLIP_CSS = `
.slips{display:grid;grid-template-columns:1fr 1fr;gap:0}
.slip{border:1px dashed #94a3b8;padding:5mm 6mm;height:132mm;box-sizing:border-box;page-break-inside:avoid;display:flex;flex-direction:column;gap:2.5mm}
.slip h1{font-size:13pt;margin:0}
.slip .kind{font-size:9pt;text-transform:uppercase;letter-spacing:.06em;color:#475569}
.slip .who{font-size:12pt;font-weight:700}
.slip .kids{font-size:9.5pt;color:#334155}
.slip .row{font-size:10pt}
.slip .code{font-family:ui-monospace,Menlo,Consolas,monospace;font-size:22pt;font-weight:700;letter-spacing:.15em;text-align:center;border:1.5px solid #102A43;border-radius:3mm;padding:2mm 0}
.slip ol{margin:0;padding-left:5mm;font-size:9.5pt;line-height:1.35}
.slip .keep{font-size:8.5pt;font-weight:700;color:#9a3412;margin-top:auto}
@media print{.slips{gap:0}}`;

const spaced = (c: string) => `${c.slice(0, 4)} ${c.slice(4)}`;
const until = (iso: string) => iso.slice(0, 10);

export function renderSignInSlips(d: SignInSlipsData): string {
  const slips = d.slips
    .map((s) => {
      const kindWord = s.kind === "parent" ? t("pdf.slipParent") : t("pdf.slipStudent");
      const withWord = s.kind === "parent" ? t("pdf.slipPhone") : t("pdf.slipStudentNumber");
      const steps = s.code
        ? `<ol><li>${esc(t("pdf.slipStep1", { appUrl: d.appUrl }))}</li><li>${esc(t("pdf.slipStep2"))}</li><li>${esc(t("pdf.slipStep3"))}</li></ol>`
        : `<p class="row">${esc(t("pdf.slipHasPassword", { appUrl: d.appUrl }))}</p>`;
      return `<section class="slip">
<div class="kind">${esc(kindWord)}</div>
<h1>${esc(d.school.name)}</h1>
<div class="who">${esc(s.name)}</div>
${s.children.length ? `<div class="kids">${esc(s.children.join(", "))}</div>` : ""}
<div class="row">${esc(withWord)}: <b>${esc(s.signInWith)}</b></div>
${s.code ? `<div class="row">${esc(t("pdf.slipCode"))}</div><div class="code">${esc(spaced(s.code))}</div><div class="row">${esc(t("pdf.slipUntil", { date: until(s.expiresAt ?? "") }))}</div>` : ""}
${steps}
<div class="keep">${esc(t("pdf.slipKeep"))}</div>
</section>`;
    })
    .join("");
  return documentShell(t("pdf.slipTitle"), `<style>${SLIP_CSS}</style><div class="slips">${slips}</div>`, {
    size: "A4",
    orientation: "portrait",
    marginMm: 8,
  });
}
