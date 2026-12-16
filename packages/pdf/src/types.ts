export interface SchoolHeader {
  name: string;
  address?: string | null;
  contact?: string | null; // "Email: … · Tel: …"
  logoDataUrl?: string | null;
}

/** School-supplied images only. EduCore never draws or invents signatures or stamps. */
export interface SignatureImages {
  classTeacher?: string | null;
  registrar?: string | null;
  principal?: string | null;
  stamp?: string | null;
}

export type CellValue = number | null | "T";

export interface ReportCardSubject {
  name: string;
  /** Periods 1–6 as displayed integers (null = no grade; "T" shown for transfer grades is added by marks). */
  periods: (number | null)[];
  /** Semester 1 and 2 exams. */
  exams: (number | null)[];
  /** Semester averages 1 and 2. */
  semesterAverages: (number | null)[];
  yearAverage: number | null;
  transferPeriods?: number[]; // 0-based period indexes that came from the old school (RES-11)
}

export interface ReportCardData {
  school: SchoolHeader;
  reference: string;
  statusBadge?: string | null; // e.g. "PROMOTED"
  student: { name: string; classLabel: string; yearName: string; admissionNumber: string };
  passMark: number;
  subjects: ReportCardSubject[];
  /** Per column (11 columns: P1 P2 P3 Ex Ave P4 P5 P6 Ex Ave Yr). */
  rank?: (string | null)[] | null;
  conduct?: (string | null)[];
  progress?: (string | null)[];
  daysAbsent?: (number | null)[];
  daysPresent?: (number | null)[];
  conductKey: { code: string; label: string }[];
  /** Class teacher's remark for the latest period on the card, and the principal's for the semester (RES-09). */
  teacherComment?: string | null;
  principalComment?: string | null;
  promotion?: { promotedTo?: string | null; conditionIn?: string | null; retainedIn?: string | null } | null;
  issuedOn?: string | null;
  replaced?: boolean;
  signatures?: SignatureImages;
}

export interface RatingReportCardData {
  school: SchoolHeader;
  reference: string;
  student: { name: string; classLabel: string; yearName: string; admissionNumber: string };
  periodNames: string[];
  scale: { code: string; label: string }[];
  areas: { name: string; items: { label: string; ratings: (string | null)[] }[] }[];
  daysPresent?: number | null;
  daysAbsent?: number | null;
  teacherComment?: string | null;
  principalComment?: string | null;
  promotion?: { promotedTo?: string | null; retainedIn?: string | null } | null;
  issuedOn?: string | null;
  signatures?: SignatureImages;
}

export interface TranscriptYear {
  gradeLabel: string; // "GRADE 8 (EIGHT) ACADEMIC 2025/2026"
  subjects: { name: string; sem1: number | null; sem2: number | null; year: number | null }[];
}

export interface TranscriptData {
  school: SchoolHeader;
  reference: string;
  issuedOn: string;
  student: {
    name: string;
    sex: string;
    nationality?: string | null;
    yearEnrolled: string;
    reasonForTransfer?: string | null;
  };
  years: TranscriptYear[];
  statement: {
    promotedTo?: string | null;
    conditionIn?: string | null;
    retainedIn?: string | null;
    notToReturn?: string | null;
  };
  signatures?: SignatureImages;
}

export interface ReceiptData {
  school: SchoolHeader;
  receiptNumber: string;
  studentName: string;
  admissionNumber: string;
  amount: string; // formatted with currency, e.g. "US$25.00"
  method: string;
  receivedOn: string;
  paidToward: { label: string; amount: string }[];
  extraPaid?: string | null;
  waitingToCheck: boolean;
  cancelled: boolean;
  recordedBy: string;
}

/** One sign-in slip for a parent or student (PRT-04). The code is printed once and never stored. */
export interface SignInSlip {
  kind: "parent" | "student";
  name: string;
  signInWith: string;
  children: string[];
  code: string | null;
  expiresAt: string | null;
}

export interface SignInSlipsData {
  school: SchoolHeader;
  appUrl: string;
  slips: SignInSlip[];
}

/** One printed broadsheet (grade list) for a class: what the results page shows (RES-07). */
export interface BroadsheetData {
  school: SchoolHeader;
  classLabel: string;
  scopeName: string; // "Period 2", "1st Semester", "2026/2027"
  yearName: string;
  passMark: number;
  ranked: boolean;
  subjects: { code: string; name: string }[];
  rows: {
    name: string;
    admissionNumber: string;
    left: boolean;
    /** Displayed mark, or a short word: "—" none, "NE" not enrolled, "NC" not complete. */
    marks: (number | "—" | "NE" | "NC")[];
    aggregate: number | null;
    average: string | null;
    position: number | null;
  }[];
  printedOn: string;
}

/** A plain printed table (attendance reports, lists): title, header row, rows, note (13.3). */
export interface TableReportData {
  school: SchoolHeader;
  title: string;
  subtitle?: string | null;
  header: string[];
  rows: (string | number | null)[][];
  footnote?: string | null;
  printedOn: string;
  landscape?: boolean;
  /** Cells to print in red and bold, as "row:column" (0-based), e.g. absences. */
  highlight?: string[];
}
