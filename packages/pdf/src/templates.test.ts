import { describe, expect, it } from "vitest";
import { findBannedWords } from "@educore/shared";
import {
  renderRatingReportCard,
  renderReceipt,
  renderBroadsheet,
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

describe("sign-in slips (PRT-04)", () => {
  it("prints the code, how to sign in, and escapes names", async () => {
    const { renderSignInSlips } = await import("./templates/signInSlips.js");
    const html = renderSignInSlips({
      school: { name: "Sample Hope Academy" },
      appUrl: "educore.example",
      slips: [
        {
          kind: "parent",
          name: "Musu <b>K</b>",
          signInWith: "0770 123 456",
          children: ["Aaron (Grade 7A)"],
          code: "12345678",
          expiresAt: "2026-12-18T08:00:00Z",
        },
        {
          kind: "student",
          name: "Peter Doe",
          signInWith: "SHA-2026-0013",
          children: ["Grade 10A"],
          code: null,
          expiresAt: null,
        },
      ],
    });
    expect(html).toContain("1234 5678");
    expect(html).toContain("2026-12-18");
    expect(html).toContain("Musu &lt;b&gt;K&lt;/b&gt;");
    expect(html).toContain("SHA-2026-0013");
    expect(html).toContain("already have an EduCore password");
    expect(html).not.toMatch(/<script/i);
  });
});

describe("broadsheet (RES-07)", () => {
  const data = {
    school: { name: "Sample High <School>" },
    classLabel: "Grade 8",
    scopeName: "1st Semester",
    yearName: "2026/2027",
    passMark: 70,
    ranked: true,
    subjects: [
      { code: "MATH", name: "Mathematics" },
      { code: "ENG", name: "English" },
    ],
    rows: [
      {
        name: "Ann Results",
        admissionNumber: "SHA-1",
        left: false,
        marks: [75, 60] as (number | "—" | "NE" | "NC")[],
        aggregate: 135,
        average: "67.5",
        position: 2,
      },
      {
        name: "Joy Results",
        admissionNumber: "SHA-2",
        left: true,
        marks: [72, "NC"] as (number | "—" | "NE" | "NC")[],
        aggregate: 72,
        average: "72.0",
        position: null,
      },
    ],
    printedOn: "2026-12-15",
  };
  it("prints landscape with failing marks in red, positions when ranking is on, and escapes names", () => {
    const h = renderBroadsheet(data);
    expect(h).toContain("A4 landscape");
    expect(h).toContain('<td class="fail">60</td>');
    expect(h).toContain("<td>75</td>");
    expect(h).toContain("NC");
    expect(h).toContain("Sample High &lt;School&gt;");
    expect(h).toContain("Position");
  });
  it("has no position column when ranking is off", () => {
    expect(renderBroadsheet({ ...data, ranked: false })).not.toContain("Position");
  });
});

describe("report card remarks and the conduct switch (RES-09, D53)", () => {
  it("prints the class teacher's and principal's remarks, escaped", async () => {
    const { renderReportCard, SAMPLE_REPORT_CARD } = await import("./browser.js");
    const h = renderReportCard({
      ...SAMPLE_REPORT_CARD,
      teacherComment: "Works hard <always>",
      principalComment: "Keep it up",
    });
    expect(h).toContain("Works hard &lt;always&gt;");
    expect(h).toContain("Keep it up");
  });
  it("leaves out the conduct rows and key when the school turned them off", async () => {
    const { renderReportCard, SAMPLE_REPORT_CARD } = await import("./browser.js");
    const h = renderReportCard({ ...SAMPLE_REPORT_CARD, conduct: undefined, progress: undefined });
    expect(h).not.toContain("Excellent");
  });
});

describe("table report (13.3)", () => {
  it("prints the header, rows and marked cells, escaping names", async () => {
    const { renderTableReport } = await import("./browser.js");
    const h = renderTableReport({
      school: { name: "Sample High" },
      title: "Grade 4 attendance 2026-12",
      header: ["Student", "07", "08"],
      rows: [["Ann <b>Roll</b>", "P", "A"]],
      highlight: ["0:2"],
      footnote: "P present",
      printedOn: "2026-12-15",
      landscape: true,
    });
    expect(h).toContain("A4 landscape");
    expect(h).toContain("Ann &lt;b&gt;Roll&lt;/b&gt;");
    expect(h).toContain('<td class="fail">A</td>');
    expect(h).toContain("P present");
  });
});
