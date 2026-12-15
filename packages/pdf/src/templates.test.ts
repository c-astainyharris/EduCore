import { describe, expect, it } from "vitest";
import { findBannedWords } from "@educore/shared";
import {
  renderRatingReportCard,
  renderReceipt,
  renderReportCard,
  renderTranscript,
  SAMPLE_RATING_CARD,
  SAMPLE_REPORT_CARD,
  SAMPLE_TRANSCRIPT,
  subjectColumns,
} from "./index.js";

const text = (html: string) =>
  html
    .replace(/<style>[\s\S]*?<\/style>/g, "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ");

describe("Liberian report card (number grading)", () => {
  const html = renderReportCard(SAMPLE_REPORT_CARD);
  it("has the six-period, two-exam, yearly-average layout", () => {
    expect(subjectColumns(SAMPLE_REPORT_CARD.subjects[0]!)).toEqual([
      89, 83, 95, 95, 91, 100, 92, 91, 91, 94, 92,
    ]);
    expect(html).toContain("1ST SEMESTER");
    expect(html).toContain("Yrly Ave.");
    for (const label of [
      "Aggregate",
      "Average",
      "Conduct / Behavior",
      "Progress",
      "Days Absent",
      "Days Present",
    ])
      expect(html).toContain(label);
  });
  it("adds the aggregate row correctly", () => {
    // Period 1 column: 89 + 96 + 97 + 91 + 88 + 94 = 555, average 92.5
    expect(text(html)).toContain("Aggregate 555");
    expect(text(html)).toContain("Average 92.5");
  });
  it("prints grades below the pass mark in red", () => {
    expect(html).toMatch(/class="fail">68</);
  });
  it("leaves signatures and the stamp blank (no invented signatures)", () => {
    expect(html).toContain("Class Teacher&#39;s Signature");
    expect(html).toContain("Official School Stamp");
    expect(html).not.toMatch(/<img[^>]+signature/i);
  });
  it("escapes values", () => {
    const evil = renderReportCard({
      ...SAMPLE_REPORT_CARD,
      student: { ...SAMPLE_REPORT_CARD.student, name: "<script>x</script>" },
    });
    expect(evil).not.toContain("<script>x</script>");
    expect(evil).toContain("&lt;script&gt;");
  });
  it("ignores non-image data in signature slots", () => {
    const h = renderReportCard({ ...SAMPLE_REPORT_CARD, signatures: { principal: "javascript:alert(1)" } });
    expect(h).not.toContain("javascript:");
  });
  it("uses no banned words", () => {
    expect(findBannedWords(text(html))).toEqual([]);
  });
});

describe("Nursery/Kindergarten report card, transcript and receipt", () => {
  it("rating card lists skill areas and the rating key", () => {
    const h = renderRatingReportCard(SAMPLE_RATING_CARD);
    expect(h).toContain("Knows letters A to Z");
    expect(text(h)).toContain("CD = Can do");
  });
  it("transcript has the Liberian statement and aggregate rows", () => {
    const h = text(renderTranscript(SAMPLE_TRANSCRIPT));
    for (const s of [
      "Official Transcript",
      "Reason for Transfer",
      "Promoted to",
      "Condition in",
      "Retained in",
      "Not to Return",
    ])
      expect(h).toContain(s);
    expect(h).toContain("Aggregate 497");
  });
  it("receipt shows waiting to check", () => {
    const h = renderReceipt({
      school: SAMPLE_REPORT_CARD.school,
      receiptNumber: "RCP-000001",
      studentName: "A",
      admissionNumber: "B",
      amount: "US$25.00",
      method: "Mobile money",
      receivedOn: "14 Sep 2027",
      paidToward: [],
      waitingToCheck: true,
      cancelled: false,
      recordedBy: "C",
    });
    expect(h).toContain("Waiting to check");
  });
});
