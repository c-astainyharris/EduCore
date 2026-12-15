import { t } from "@educore/shared";
import { esc, safeImage } from "../html.js";
import type { SchoolHeader, SignatureImages } from "../types.js";

export function schoolHead(school: SchoolHeader, right: string): string {
  const logo = safeImage(school.logoDataUrl);
  return `<div class="head">${logo ? `<img class="logo" src="${logo}" alt="">` : `<div style="width:56px"></div>`}
<div class="mid"><h1>${esc(school.name)}</h1>${school.address ? `<p>${esc(school.address)}</p>` : ""}${school.contact ? `<p>${esc(school.contact)}</p>` : ""}</div>
<div class="ref">${right}</div></div>`;
}

/** Blank lines for real officers to sign; a school-supplied image is shown only if given. */
export function signatureBlock(slots: { label: string; image?: string | null }[]): string {
  const cols = `grid-template-columns:repeat(${slots.length},1fr)`;
  return `<div class="signs" style="${cols}">${slots
    .map((s) => {
      const img = safeImage(s.image);
      return `<div><div class="line">${img ? `<img src="${img}" alt="">` : ""}</div>${esc(s.label)}<div style="font-size:9px;margin-top:2px">${esc(t("pdf.nameLine"))}: ____________________</div></div>`;
    })
    .join("")}</div>`;
}

export function stampFooter(issuedOn: string | null | undefined, signatures?: SignatureImages): string {
  const stamp = safeImage(signatures?.stamp);
  return `<div class="foot"><div style="font-size:10px;color:#475569">${esc(t("pdf.dateIssued"))}: ${issuedOn ? esc(issuedOn) : "____________________"}</div>
<div class="stamp">${stamp ? `<img src="${stamp}" alt="">` : `<span>${esc(t("pdf.stampHere"))}</span><small>${esc(t("pdf.stampHint"))}</small>`}</div></div>`;
}
