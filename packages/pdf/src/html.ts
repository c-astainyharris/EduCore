// Tiny HTML helpers: every value is escaped (18.1 Output: PDF templates escape all values).
export function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** Only data: URLs of PNG or JPEG images supplied by the school are allowed as images. */
export function safeImage(dataUrl: string | null | undefined): string | null {
  if (!dataUrl) return null;
  return /^data:image\/(png|jpeg);base64,[A-Za-z0-9+/=]+$/.test(dataUrl) ? dataUrl : null;
}

export const BASE_CSS = `
*{box-sizing:border-box}
body{font-family:"Inter","Segoe UI",Arial,sans-serif;color:#0f172a;margin:0;font-size:11px;line-height:1.35}
.sheet{padding:0}
.head{display:flex;align-items:center;gap:12px;border-bottom:2px solid #102a43;padding-bottom:8px}
.head .logo{width:56px;height:56px;object-fit:contain}
.head .mid{flex:1;text-align:center}
.head h1{margin:0;font-size:18px;letter-spacing:.02em;color:#102a43;text-transform:uppercase}
.head p{margin:1px 0;color:#475569;font-size:10px}
.ref{font-family:"Red Hat Mono",Consolas,monospace;font-size:10px;color:#475569;text-align:right}
.badge{display:inline-block;border:2px solid #15803d;color:#15803d;border-radius:4px;padding:2px 8px;font-weight:700;text-transform:uppercase;letter-spacing:.06em}
h2.title{text-align:center;text-decoration:underline;text-underline-offset:3px;font-size:14px;margin:10px 0 8px;text-transform:uppercase}
.meta{display:grid;grid-template-columns:repeat(4,1fr);gap:4px 12px;background:#f1f5f9;border:1px solid #e2e8f0;border-radius:6px;padding:6px 8px;margin-bottom:8px}
.meta span{color:#475569}
table.grid{width:100%;border-collapse:collapse;font-variant-numeric:tabular-nums}
table.grid th,table.grid td{border:1px solid #94a3b8;padding:3px 4px;text-align:center}
table.grid th{background:#f1f5f9;font-size:10px}
table.grid td.subj,table.grid th.subj{text-align:left}
table.grid td.ave{font-weight:700;background:#eef4fb}
table.grid tr.sum td{background:#f8fafc;font-weight:600}
.fail{color:#b91c1c;font-weight:700}
.boxes{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:8px}
.box{border:1px solid #e2e8f0;background:#f8fafc;border-radius:6px;padding:6px 8px}
.signs{display:grid;gap:24px;margin-top:18px;text-align:center}
.signs .line{height:40px;border-bottom:1px solid #334155;margin:0 6px 4px;display:flex;align-items:flex-end;justify-content:center}
.signs .line img{max-height:38px;max-width:100%}
.foot{display:flex;justify-content:space-between;align-items:flex-end;margin-top:10px}
.stamp{width:142px;height:92px;border:1.5px dashed #64748b;border-radius:8px;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center;color:#475569;font-size:10px;text-transform:uppercase;letter-spacing:.04em}
.stamp small{text-transform:none;font-size:9px;letter-spacing:0;margin-top:3px}
.stamp img{max-width:90px;max-height:70px}
.page-break{break-after:page}
`;

export function documentShell(
  title: string,
  body: string,
  page: { size: "A4"; orientation: "portrait" | "landscape"; marginMm: number },
): string {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>${esc(title)}</title>
<style>@page{size:${page.size} ${page.orientation};margin:${page.marginMm}mm}${BASE_CSS}</style></head><body>${body}</body></html>`;
}
