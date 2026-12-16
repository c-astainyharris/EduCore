// Browser-safe entry: templates and samples only (no Playwright).
export * from "./types.js";
export { esc, safeImage } from "./html.js";
export { renderReportCard, subjectColumns } from "./templates/reportCard.js";
export { renderRatingReportCard } from "./templates/ratingReportCard.js";
export { renderTranscript } from "./templates/transcript.js";
export { renderReceipt } from "./templates/receipt.js";
export { renderBroadsheet } from "./templates/broadsheet.js";
export { renderTableReport } from "./templates/tableReport.js";
export { renderSignInSlips } from "./templates/signInSlips.js";
export * from "./samples.js";
