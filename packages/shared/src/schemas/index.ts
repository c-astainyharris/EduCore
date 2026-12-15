// Zod request schemas shared by client and server (spec 4.3, 15.1).
// Strict objects reject unknown fields (18.1 Input).
import { z } from "zod";
import { CURRENCIES } from "../money.js";
import { FEATURE_CODES, FEATURE_STATES, PLAN_CODES } from "../features.js";
import { PERMISSIONS } from "../permissions.js";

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

export const mfaSchema = z.object({ code: z.string().regex(/^\d{6}$/) }).strict();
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

export const reasonSchema = z.object({ reason: z.string().trim().min(10).max(500) }).strict();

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

/** ENT-04 */
export const featureSwitchSchema = z
  .object({
    state: z.enum(FEATURE_STATES),
    until: isoDate.nullable().optional(),
    reason: z.string().trim().min(5).max(300),
  })
  .strict();
export const planAssignSchema = z
  .object({ plan: z.enum(PLAN_CODES), reason: z.string().trim().min(5).max(300) })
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
  })
  .strict();
