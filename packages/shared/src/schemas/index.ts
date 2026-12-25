// Zod request schemas shared by client and server (spec 4.3, 15.1).
// Strict objects reject unknown fields (18.1 Input).
import { z } from "zod";
import { CURRENCIES } from "../money.js";
import { FEATURE_CODES, FEATURE_STATES } from "../features.js";
import { PERMISSIONS } from "../permissions.js";
import { normalisePhone } from "../phone.js";

export const uuid = z.string().uuid();
export const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the form YYYY-MM-DD");
export const phoneE164 = z.string().regex(/^\+\d{8,15}$/, "Use the form +231770123456");

export const loginSchema = z
  .object({
    identifier: z.string().trim().min(3).max(120),
    password: z.string().min(1).max(200),
  })
  .strict();
export type LoginInput = z.infer<typeof loginSchema>;

// A 6-digit security-app code, or one of the 8-character recovery codes (AUTH-09).
// Spaces and dashes are ignored so a code can be typed the way it was written down.
export const mfaSchema = z
  .object({
    code: z.preprocess(
      (v) => (typeof v === "string" ? v.replace(/[\s-]/g, "") : v),
      z.string().regex(/^\d{6}$|^[A-Za-z0-9]{8,10}$/),
    ),
  })
  .strict();
export const activeSchoolSchema = z.object({ schoolId: uuid }).strict();

export const passwordSchema = z.string().min(10).max(200);
export const activateSchema = z
  .object({
    identifier: z.string().trim().min(3).max(120),
    code: z.string().min(6).max(32),
    password: passwordSchema,
  })
  .strict();

export const attendanceStatus = z.enum(["present", "absent", "late", "excused"]);
export type AttendanceStatus = z.infer<typeof attendanceStatus>;

/** 10.2 sync protocol body. The Idempotency-Key header carries the operation ID. */
export const rollSubmitSchema = z
  .object({
    sectionId: uuid,
    date: isoDate,
    baseVersion: z.number().int().min(0),
    capturedAt: z.string().datetime(),
    /** ATT-05: needed when an earlier day's roll is changed; kept in the activity log. */
    changeReason: z.string().trim().min(10).max(300).optional(),
    records: z
      .array(
        z
          .object({
            studentId: uuid,
            status: attendanceStatus,
            reason: z.string().trim().max(200).nullable(),
          })
          .strict()
          .refine((r) => r.status !== "excused" || (r.reason && r.reason.length > 0), {
            message: "A reason is needed for excused",
            path: ["reason"],
          }),
      )
      .min(1)
      .max(200),
  })
  .strict();
export const rollChangeSchema = z
  .object({
    version: z.number().int().min(1),
    reason: z.string().trim().min(10).max(300),
    records: z
      .array(
        z
          .object({
            studentId: uuid,
            status: attendanceStatus,
            reason: z.string().trim().max(200).nullable(),
          })
          .strict()
          .refine((r) => r.status !== "excused" || (r.reason && r.reason.length > 0), {
            message: "A reason is needed for excused",
            path: ["reason"],
          }),
      )
      .min(1)
      .max(200),
  })
  .strict();
export type RollSubmitInput = z.infer<typeof rollSubmitSchema>;

export const currency = z.enum(CURRENCIES);
export const paymentMethod = z.enum(["cash", "bank_deposit", "mobile_money", "other"]);

/** FIN-04 */
export const paymentCreateSchema = z
  .object({
    studentId: uuid,
    amountMinor: z.number().int().positive().max(1_000_000_000_00),
    currency,
    method: paymentMethod,
    externalReference: z.string().trim().min(1).max(80).nullable().optional(),
    receivedOn: isoDate,
  })
  .strict()
  .refine((p) => p.method === "cash" || !!p.externalReference, {
    message: "A transaction number is needed for non-cash payments",
    path: ["externalReference"],
  });
export type PaymentCreateInput = z.infer<typeof paymentCreateSchema>;

/** FIN-01: a fee structure for one class or a whole level, in one currency. */
export const feeItemSchema = z
  .object({
    name: z.string().trim().min(2).max(80),
    amountMinor: z.number().int().positive().max(1_000_000_000_00),
    dueOn: isoDate,
  })
  .strict();
export const feeStructureSchema = z
  .object({
    name: z.string().trim().min(3).max(100),
    yearId: uuid.optional(),
    levelId: uuid.optional(),
    classId: uuid.optional(),
    currency,
    items: z.array(feeItemSchema).min(1).max(30),
  })
  .strict()
  .refine((v) => !!v.levelId !== !!v.classId, { message: "Choose a class or a level", path: ["classId"] });
export type FeeStructureInput = z.infer<typeof feeStructureSchema>;

/** FIN-02, FIN-03: one bill from a fee structure, or a one-off bill with its own lines. */
export const invoiceCreateSchema = z
  .object({
    studentId: uuid,
    feeStructureId: uuid.optional(),
    currency: currency.optional(),
    dueOn: isoDate.optional(),
    items: z
      .array(
        z
          .object({
            name: z.string().trim().min(2).max(80),
            amountMinor: z.number().int().positive().max(1_000_000_000_00),
          })
          .strict(),
      )
      .min(1)
      .max(30)
      .optional(),
  })
  .strict()
  .refine((v) => !!v.feeStructureId !== !!v.items, {
    message: "Use a fee structure or your own lines",
    path: ["items"],
  })
  .refine((v) => !v.items || (!!v.currency && !!v.dueOn), {
    message: "Currency and due date are needed",
    path: ["currency"],
  });

/** FIN-02: bills for every student a fee structure covers, optionally one section only. */
export const invoiceBulkSchema = z.object({ feeStructureId: uuid, sectionId: uuid.optional() }).strict();

export const invoiceListQuery = z
  .object({
    sectionId: uuid.optional(),
    studentId: uuid.optional(),
    feeStructureId: uuid.optional(),
    status: z.enum(["issued", "partly_paid", "paid", "void"]).optional(),
  })
  .strict();

export const paymentListQuery = z
  .object({ status: z.enum(["unverified", "verified", "reversed"]).optional(), on: isoDate.optional() })
  .strict();

export const reasonSchema = z.object({ reason: z.string().trim().min(10).max(500) }).strict();

/** FIN-11: ask to reduce what a bill charges; another person must approve it. */
export const discountCreateSchema = z
  .object({
    amountMinor: z.number().int().positive().max(1_000_000_000_00),
    reason: z.string().trim().min(10).max(500),
  })
  .strict();
export type DiscountCreateInput = z.infer<typeof discountCreateSchema>;

export const guardianInput = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    relationship: z.string().trim().min(2).max(40),
    phone: phoneE164,
  })
  .strict();

/** STU-01 */
export const admissionCreateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(60),
    middleName: z.string().trim().max(60).optional(),
    lastName: z.string().trim().min(1).max(60),
    dateOfBirth: isoDate,
    sex: z.enum(["female", "male"]),
    appliedClassId: uuid,
    previousSchool: z.string().trim().max(120).optional(),
    nationality: z.string().trim().max(60).optional(),
    guardians: z.array(guardianInput).min(1).max(2),
  })
  .strict();
export type AdmissionCreateInput = z.infer<typeof admissionCreateSchema>;

export const admissionApproveSchema = z
  .object({ sectionId: uuid, notDuplicateConfirmed: z.boolean().default(false) })
  .strict();

/** STU-02: the applications list can be narrowed to one status and class. */
export const admissionQuerySchema = z
  .object({
    status: z.enum(["draft", "submitted", "incomplete", "approved", "rejected"]).optional(),
    classId: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(500).default(200),
  })
  .strict();

/** STU-02: why an application goes back for more information or is refused. */
export const admissionReasonSchema = z.object({ reason: z.string().trim().min(3).max(300) }).strict();

/** STU-05: a kept document (birth certificate, immunization record...) is PDF or JPEG, max 5 MB. */
export const STUDENT_DOCUMENT_MAX_BYTES = 5 * 1024 * 1024;
export const studentDocumentUploadSchema = z
  .object({
    type: z.string().trim().min(2).max(40),
    data: z
      .string()
      .max(Math.ceil((STUDENT_DOCUMENT_MAX_BYTES * 4) / 3) + 8)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
  })
  .strict();
export type StudentDocumentUpload = z.infer<typeof studentDocumentUploadSchema>;

/** RES-10: rating cells for a Nursery/Kindergarten gradesheet; version guards like scores. */
export const ratingsPutSchema = z
  .object({
    version: z.number().int().min(0),
    cells: z
      .array(
        z
          .object({
            studentId: uuid,
            itemKey: z.string().trim().min(1).max(60),
            ratingCode: z.string().trim().min(1).max(10).nullable().optional(),
            notAssessed: z.boolean().optional(),
          })
          .strict(),
      )
      .max(4000),
  })
  .strict();
export type RatingsPutInput = z.infer<typeof ratingsPutSchema>;

/** RES-06: ask to change grades that are already released; applied only on approval. */
export const correctionRequestSchema = z
  .object({
    reason: z.string().trim().min(10).max(500),
    cells: z
      .array(
        z
          .object({
            assessmentId: uuid,
            studentId: uuid,
            score: z.number().min(0).max(1000).nullable(),
            flag: z.enum(["absent", "excused"]).nullable().optional(),
          })
          .strict(),
      )
      .max(2000)
      .optional(),
    ratings: z
      .array(
        z
          .object({
            studentId: uuid,
            itemKey: z.string().trim().min(1).max(60),
            ratingCode: z.string().trim().min(1).max(10).nullable().optional(),
            notAssessed: z.boolean().optional(),
          })
          .strict(),
      )
      .max(4000)
      .optional(),
  })
  .strict()
  .refine((v) => (v.cells?.length ?? 0) + (v.ratings?.length ?? 0) > 0, {
    message: "Give at least one changed grade",
  });
export type CorrectionRequestInput = z.infer<typeof correctionRequestSchema>;

/** RES-11: marks from the student's previous school, entered by staff and approved by another. */
export const transferGradesCreateSchema = z
  .object({
    sourceSchool: z.string().trim().min(2).max(120),
    entries: z
      .array(
        z
          .object({
            subjectId: uuid,
            scope: z.enum(["period", "exam"]),
            scopeId: uuid,
            value: z.number().min(0).max(100),
          })
          .strict(),
      )
      .min(1)
      .max(60),
  })
  .strict();
export type TransferGradesCreateInput = z.infer<typeof transferGradesCreateSchema>;

/** RES-09, D53: conduct, progress and remarks for a class, for one period (class teacher) or semester (principal). */
const markCode = z.enum(["E", "G", "S", "I", "U"]).nullable();
export const classReportQuery = z
  .object({ sectionId: uuid, scope: z.enum(["period", "semester"]), scopeId: uuid })
  .strict();
export const classReportSaveSchema = z
  .object({
    sectionId: uuid,
    scope: z.enum(["period", "semester"]),
    scopeId: uuid,
    rows: z
      .array(
        z
          .object({
            studentId: uuid,
            conduct: markCode.optional(),
            progress: markCode.optional(),
            remark: z.string().trim().max(300).nullable().optional(),
          })
          .strict(),
      )
      .min(1)
      .max(120),
  })
  .strict();
export type ClassReportSave = z.infer<typeof classReportSaveSchema>;

/** SCH-03: a school makes its own classes and sections (no fixed list). */
const sectionName = z.string().trim().min(1).max(10);
export const classCreateSchema = z
  .object({
    levelId: uuid,
    name: z.string().trim().min(1).max(40),
    isGraduating: z.boolean().default(false),
    sections: z.array(sectionName).min(1).max(12).default(["A"]),
  })
  .strict();
export const classUpdateSchema = z
  .object({
    name: z.string().trim().min(1).max(40).optional(),
    isGraduating: z.boolean().optional(),
    nextClassId: uuid.nullable().optional(),
  })
  .strict();
export const sectionCreateSchema = z.object({ classId: uuid, name: sectionName }).strict();
export const sectionUpdateSchema = z.object({ name: sectionName }).strict();

/** SCH-04: subjects (number grading) and skill areas (Nursery and KG rating). */
export const subjectCreateSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9]{2,12}$/, "2 to 12 letters or numbers, like MATH"),
    name: z.string().trim().min(2).max(60),
    kind: z.enum(["subject", "skill_area"]).default("subject"),
  })
  .strict();
export const subjectUpdateSchema = z.object({ name: z.string().trim().min(2).max(60) }).strict();

/** The subjects a class takes, in report card order; core subjects count for promotion. */
export const classSubjectsSchema = z
  .object({
    subjects: z.array(z.object({ subjectId: uuid, isCore: z.boolean().default(true) }).strict()).max(30),
  })
  .strict();

/** SCH-06: who teaches each subject of a section this year, and who is its class teacher. */
export const sectionTeachersSchema = z
  .object({
    classTeacherMembershipId: uuid.nullable(),
    subjects: z.array(z.object({ subjectId: uuid, membershipId: uuid.nullable() }).strict()).max(30),
  })
  .strict();

/** D62: per level, when a student repeats and when they go to summer school. */
export const promotionRulesSchema = z
  .object({
    passMark: z.number().int().min(1).max(100),
    repeatBelowAverage: z.number().min(0).max(100),
    redAllowed: z.number().int().min(0).max(15),
    summerMaxRed: z.number().int().min(0).max(15),
    reason: z.string().trim().min(10).max(300),
  })
  .strict()
  .refine((r) => r.redAllowed <= r.summerMaxRed, {
    path: ["summerMaxRed"],
    message: "Must be at least the number of red marks allowed",
  });
export const PROMOTION_DECISIONS = ["promote", "conditional", "repeat", "graduate", "not_to_return"] as const;
export const promotionDecideSchema = z
  .object({
    sectionId: uuid,
    decisions: z
      .array(
        z
          .object({
            studentId: uuid,
            decision: z.enum(PROMOTION_DECISIONS),
            reason: z.string().trim().min(10).max(300).optional(),
            summerSubjectIds: z.array(uuid).max(15).optional(),
          })
          .strict(),
      )
      .min(1)
      .max(120),
  })
  .strict();
export const summerSchoolSchema = z
  .object({
    scores: z
      .array(z.object({ subjectId: uuid, score: z.number().min(0).max(100).multipleOf(0.01) }).strict())
      .min(1)
      .max(15),
  })
  .strict();

/** 13.3 attendance reports; format "json" (screen) or a download. */
const reportFormat = z.enum(["json", "xlsx", "csv"]).default("json");
export const attendanceDailyQuery = z.object({ date: isoDate, format: reportFormat }).strict();
export const attendanceMonthlyQuery = z
  .object({
    sectionId: uuid,
    month: z.string().regex(/^\d{4}-\d{2}$/, "Use the form YYYY-MM"),
    format: reportFormat,
  })
  .strict();
export const attendanceStudentQuery = z
  .object({ studentId: uuid, from: isoDate.optional(), to: isoDate.optional(), format: reportFormat })
  .strict();

/** SCH-02: a school year with its semesters, marking periods, exam weeks and days off. */
const periodInput = z
  .object({ name: z.string().trim().min(2).max(40), startsOn: isoDate, endsOn: isoDate })
  .strict();
export const academicYearCreateSchema = z
  .object({
    name: z
      .string()
      .trim()
      .regex(/^\d{4}\/\d{4}$/, "Use the form 2027/2028"),
    startsOn: isoDate,
    endsOn: isoDate,
    semesters: z
      .array(
        z
          .object({
            name: z.string().trim().min(2).max(40),
            startsOn: isoDate,
            endsOn: isoDate,
            examStartsOn: isoDate.optional(),
            examEndsOn: isoDate.optional(),
            periods: z.array(periodInput).min(1).max(3),
          })
          .strict(),
      )
      .min(1)
      .max(4),
    daysOff: z
      .array(z.object({ date: isoDate, label: z.string().trim().min(2).max(60) }).strict())
      .max(60)
      .default([]),
  })
  .strict();
export type AcademicYearCreate = z.infer<typeof academicYearCreateSchema>;

/** SCH-07: Create a semester within a school year. */
export const semesterCreateSchema = z
  .object({
    yearId: uuid,
    name: z.string().trim().min(2).max(40),
    startsOn: isoDate,
    endsOn: isoDate,
    examStartsOn: isoDate.optional(),
    examEndsOn: isoDate.optional(),
  })
  .strict()
  .refine((s) => s.endsOn > s.startsOn, {
    message: "The semester must end after it starts",
    path: ["endsOn"],
  })
  .refine((s) => !!s.examStartsOn === !!s.examEndsOn, {
    message: "Give both exam dates or neither",
    path: ["examStartsOn"],
  })
  .refine(
    (s) =>
      !s.examStartsOn ||
      !s.examEndsOn ||
      (s.examStartsOn >= s.startsOn && s.examEndsOn <= s.endsOn && s.examStartsOn <= s.examEndsOn),
    {
      message: "Exam weeks must be inside the semester",
      path: ["examStartsOn"],
    },
  );
export type SemesterCreate = z.infer<typeof semesterCreateSchema>;

/** SCH-07: Create a marking period within a semester. */
export const markingPeriodCreateSchema = z
  .object({
    semesterId: uuid,
    name: z.string().trim().min(2).max(40),
    startsOn: isoDate,
    endsOn: isoDate,
  })
  .strict()
  .refine((p) => p.endsOn > p.startsOn, {
    message: "The period must end after it starts",
    path: ["endsOn"],
  });
export type MarkingPeriodCreate = z.infer<typeof markingPeriodCreateSchema>;

/** SCH-07: Add a day off to a school year. */
export const dayOffCreateSchema = z
  .object({
    yearId: uuid,
    date: isoDate,
    label: z.string().trim().min(2).max(60),
  })
  .strict();
export type DayOffCreate = z.infer<typeof dayOffCreateSchema>;

/** SCH-05: Create a new grading scheme version for a level. */
export const gradingSchemeCreateSchema = z
  .object({
    levelId: uuid,
    kind: z.enum(["number", "rating"]),
    definition: z.record(z.string(), z.unknown()),
  })
  .strict();
export type GradingSchemeCreate = z.infer<typeof gradingSchemeCreateSchema>;

/** STU-14: move students into the new school year; optional section per class. */
export const yearStartSchema = z
  .object({ toYearId: uuid, sections: z.record(uuid, uuid).default({}) })
  .strict();

/** STF-04 */
export const schoolRoleSchema = z
  .object({
    name: z.string().trim().min(2).max(40),
    description: z.string().trim().max(200).optional(),
    permissions: z.array(z.enum(PERMISSIONS)).min(1).max(PERMISSIONS.length),
  })
  .strict();
export type SchoolRoleInput = z.infer<typeof schoolRoleSchema>;

export const assignRolesSchema = z.object({ roleIds: z.array(uuid).min(1).max(12) }).strict();

/** D47: a school-facing display name for a built-in or school role. */
export const roleLabelSchema = z.object({ label: z.string().trim().min(2).max(60) }).strict();

/** 5.5: lend approval powers to a colleague for a bounded period (at most 90 days). */
export const delegationCreateSchema = z
  .object({
    toMembershipId: uuid,
    permissions: z.array(z.enum(PERMISSIONS)).min(1).max(PERMISSIONS.length),
    startsOn: isoDate.optional(),
    endsOn: isoDate,
  })
  .strict();
export type DelegationCreate = z.infer<typeof delegationCreateSchema>;

/** A phone number as typed ("0770 123 456"), stored as "+231770123456". */
export const localPhone = z
  .string()
  .trim()
  .transform((v, ctx) => {
    const p = normalisePhone(v);
    if (!p) {
      ctx.issues.push({
        code: z.ZodIssueCode.custom,
        message: "Type a phone number like 0770 123 456",
        input: v,
      });
      return z.NEVER;
    }
    return p;
  });

/** STU-09: change student details. Legal name and birth date need a reason (checked on the server against what changed). */
export const studentUpdateSchema = z
  .object({
    firstName: z.string().trim().min(1).max(60).optional(),
    middleName: z.string().trim().max(60).nullable().optional(),
    lastName: z.string().trim().min(1).max(60).optional(),
    dateOfBirth: isoDate.optional(),
    sex: z.enum(["female", "male"]).optional(),
    nationality: z.string().trim().max(60).nullable().optional(),
    reason: z.string().trim().min(10).max(500).optional(),
  })
  .strict();
export type StudentUpdateInput = z.infer<typeof studentUpdateSchema>;

/** STU-07/08: add a parent. The same phone in this school reuses the same parent record. */
export const guardianAddSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120),
    relationship: z.string().trim().min(2).max(40),
    phone: localPhone,
    reason: z.string().trim().min(10).max(500),
  })
  .strict();

/** STU-08: change a parent's details; a new phone needs a reason. */
export const guardianUpdateSchema = z
  .object({
    fullName: z.string().trim().min(2).max(120).optional(),
    phone: localPhone.optional(),
    altPhone: localPhone.nullable().optional(),
    smsOptOut: z.boolean().optional(),
    reason: z.string().trim().min(10).max(500).optional(),
  })
  .strict();

/** STU-10/12: put a student in a class this year (also brings back a student who left). */
export const enrollSchema = z.object({ sectionId: uuid, startsOn: isoDate.optional() }).strict();

/** STU-10: move to another section; another class needs a reason. */
export const enrollmentMoveSchema = z
  .object({ sectionId: uuid, on: isoDate.optional(), reason: z.string().trim().min(10).max(500).optional() })
  .strict();

export const LEAVE_KINDS = ["transferred", "withdrawn", "graduated", "deceased"] as const;
export type LeaveKind = (typeof LEAVE_KINDS)[number];

/** STU-11: the student leaves the school. */
export const enrollmentEndSchema = z
  .object({
    kind: z.enum(LEAVE_KINDS),
    on: isoDate,
    reason: z.string().trim().min(10).max(500),
    destinationSchool: z.string().trim().min(2).max(120).optional(),
  })
  .strict();

/** STF-01: add a staff member by phone, with at least one role. */
export const staffCreateSchema = z
  .object({
    fullName: z.string().trim().min(3).max(120),
    phone: localPhone,
    email: z.string().trim().toLowerCase().email().max(200).optional(),
    roleIds: z.array(uuid).min(1).max(12),
  })
  .strict();
export type StaffCreateInput = z.input<typeof staffCreateSchema>;

/** PRT-06: hide or show a child to one parent. A reason is needed to hide. */
export const portalAccessSchema = z
  .object({ visible: z.boolean(), reason: z.string().trim().min(10).max(500).optional() })
  .strict()
  .refine((v) => v.visible || !!v.reason, { message: "Say why", path: ["reason"] });

/** AUTH-10: a parent asks for a password code by SMS. */
export const smsResetSchema = z.object({ phone: localPhone }).strict();

/** 13.6.3: parent and student account list. */
export const portalAccountsQuery = z
  .object({ kind: z.enum(["parent", "student"]), sectionId: uuid.optional() })
  .strict();

export const staffRenameSchema = z.object({ fullName: z.string().trim().min(3).max(120) }).strict();

/** ENT-04 */
export const featureSwitchSchema = z
  .object({
    state: z.enum(FEATURE_STATES),
    until: isoDate.nullable().optional(),
    reason: z.string().trim().min(5).max(300),
  })
  .strict();
/** A plan code: the defaults (basic, standard, full) or one the EduCore team made (D71). */
export const planCode = z.string().regex(/^[a-z][a-z0-9_]{2,30}$/, "Lowercase letters, digits and _ only");

export const planAssignSchema = z
  .object({ plan: planCode, reason: z.string().trim().min(5).max(300) })
  .strict();
export const featureCode = z.enum(FEATURE_CODES);

/** RES-03 / RES-10 */
export const scoresPutSchema = z
  .object({
    version: z.number().int().min(0),
    cells: z
      .array(
        z
          .object({
            assessmentId: uuid,
            studentId: uuid,
            score: z.number().min(0).max(1000).multipleOf(0.01).nullable(),
            flag: z.enum(["absent", "excused"]).nullable(),
          })
          .strict()
          .refine((c) => (c.score === null) !== (c.flag === null), {
            message: "A score or a flag, not both",
          }),
      )
      .max(5000),
  })
  .strict();

export const assessmentCreateSchema = z
  .object({
    category: z.string().trim().min(1).max(40),
    title: z.string().trim().min(1).max(80),
    givenOn: isoDate.nullable().optional(),
    maxScore: z.number().positive().max(1000),
  })
  .strict();

export const gradesheetCreateSchema = z
  .object({
    sectionId: uuid,
    subjectId: uuid,
    type: z.enum(["period", "exam", "rating"]),
    periodId: uuid.nullable().optional(),
    semesterId: uuid.nullable().optional(),
  })
  .strict();

export const studentSearchSchema = z
  .object({
    q: z.string().trim().max(80).optional(),
    sectionId: uuid.optional(),
    limit: z.coerce.number().int().min(1).max(200).default(50),
    cursor: z.string().max(200).optional(),
    /** "all" also finds students who have left (not for teachers). */
    who: z.enum(["current", "all"]).default("current"),
  })
  .strict();

/** COM-01: who an announcement SMS goes to. */
export const announcementAudienceSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("all") }).strict(),
  z.object({ kind: z.literal("class"), classId: uuid }).strict(),
  z.object({ kind: z.literal("section"), sectionId: uuid }).strict(),
  z.object({ kind: z.literal("students"), studentIds: z.array(uuid).min(1).max(200) }).strict(),
]);
export type AnnouncementAudience = z.infer<typeof announcementAudienceSchema>;

const announcementFields = {
  audience: announcementAudienceSchema,
  /** COM-04: at most 3 SMS parts, so 459 characters or fewer. */
  body: z.string().trim().min(1).max(459),
};
export const announcementPreviewSchema = z.object(announcementFields).strict();
export type AnnouncementPreviewInput = z.infer<typeof announcementPreviewSchema>;

/** COM-03: sending needs the sender's confirm after seeing the preview's recipients and cost. */
export const announcementCreateSchema = z
  .object({ ...announcementFields, confirm: z.literal(true) })
  .strict();
export type AnnouncementCreateInput = z.infer<typeof announcementCreateSchema>;
