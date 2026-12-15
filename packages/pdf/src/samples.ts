// Fictional sample data for previews and tests. Not real people or schools.
import { DEFAULT_CONDUCT_SCALE, DEFAULT_RATING_SCALE } from "@educore/shared";
import type { RatingReportCardData, ReportCardData, TranscriptData } from "./types.js";

const school = {
  name: "Sample Hope Academy",
  address: "Fictional Road, Paynesville City, Montserrado County, Liberia",
  contact: "Email: office@samplehope.example · Tel: +231 770 000 099",
};

export const SAMPLE_REPORT_CARD: ReportCardData = {
  school,
  reference: "SHA-RC-2026-0001",
  statusBadge: "PROMOTED",
  student: {
    name: "Blessing N. Jones",
    classLabel: "Grade 7A",
    yearName: "2026 / 2027",
    admissionNumber: "SHA-2026-0001",
  },
  passMark: 70,
  subjects: [
    {
      name: "Bible / R.E.",
      periods: [89, 83, 95, 100, 92, 91],
      exams: [95, 91],
      semesterAverages: [91, 94],
      yearAverage: 92,
    },
    {
      name: "Mathematics",
      periods: [96, 80, 89, 80, 80, 80],
      exams: [70, 76],
      semesterAverages: [84, 79],
      yearAverage: 82,
    },
    {
      name: "English",
      periods: [97, 100, 96, 92, 92, 80],
      exams: [96, 81],
      semesterAverages: [97, 86],
      yearAverage: 92,
    },
    {
      name: "Gen. Science",
      periods: [91, 98, 97, 100, 91, 93],
      exams: [93, 95],
      semesterAverages: [95, 95],
      yearAverage: 95,
    },
    {
      name: "History",
      periods: [88, 83, 79, 81, 92, 85],
      exams: [68, 70],
      semesterAverages: [80, 82],
      yearAverage: 81,
    },
    {
      name: "French",
      periods: [94, 93, 99, 88, 88, 90],
      exams: [86, 77],
      semesterAverages: [93, 86],
      yearAverage: 90,
    },
  ],
  rank: null,
  conduct: ["G", "G", "G", "G", "G", "G", "G", "G", "G", "G", "G"],
  progress: ["S", "S", "S", "S", "S", "S", "S", "S", "S", "S", "S"],
  daysAbsent: [0, 1, 0, null, 1, 0, 0, 1, null, 1, 2],
  daysPresent: [30, 29, 30, null, 89, 30, 30, 29, null, 89, 178],
  conductKey: [...DEFAULT_CONDUCT_SCALE],
  promotion: { promotedTo: "Grade 8 (Junior High)", conditionIn: null, retainedIn: null },
  issuedOn: null,
};

export const SAMPLE_RATING_CARD: RatingReportCardData = {
  school,
  reference: "SHA-RC-2026-0102",
  student: {
    name: "Little M. Toe",
    classLabel: "K1",
    yearName: "2026 / 2027",
    admissionNumber: "SHA-2026-0017",
  },
  periodNames: ["Period 1", "Period 2", "Period 3"],
  scale: [...DEFAULT_RATING_SCALE],
  areas: [
    {
      name: "Language",
      items: [
        { label: "Knows letters A to Z", ratings: ["L", "CD", "CD"] },
        { label: "Speaks in full sentences", ratings: ["L", "L", "CD"] },
      ],
    },
    { name: "Numbers", items: [{ label: "Counts to 20", ratings: ["NY", "L", "CD"] }] },
  ],
  daysPresent: 86,
  daysAbsent: 3,
  teacherComment: "Little is a happy learner and loves story time.",
  principalComment: null,
  promotion: null,
};

export const SAMPLE_TRANSCRIPT: TranscriptData = {
  school,
  reference: "SHA-TR-2027-0004",
  issuedOn: "14 September 2027",
  student: {
    name: "Joseph Johnson",
    sex: "Male",
    nationality: "Liberian",
    yearEnrolled: "2026 / 2027",
    reasonForTransfer: "Parent's request",
  },
  years: [
    {
      gradeLabel: "GRADE 7 (SEVEN) ACADEMIC 2026/2027",
      subjects: [
        { name: "Bible", sem1: 84, sem2: 85, year: 85 },
        { name: "English", sem1: 82, sem2: 83, year: 83 },
        { name: "Mathematics", sem1: 86, sem2: 84, year: 85 },
        { name: "Gen. Science", sem1: 91, sem2: 89, year: 90 },
        { name: "History", sem1: 88, sem2: 90, year: 89 },
        { name: "Geography", sem1: 66, sem2: 80, year: 73 },
      ],
    },
  ],
  statement: { promotedTo: "Grade 8 (EIGHT)", conditionIn: null, retainedIn: null, notToReturn: null },
};
