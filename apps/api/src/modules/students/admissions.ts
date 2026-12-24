// Applications and student documents (spec 9: STU-02, STU-03, STU-05).
// An application moves draft → submitted → approved, or back as incomplete with a
// reason, or is rejected with one. Approval itself lives in routes.ts.
import {
  admissionCreateSchema,
  admissionQuerySchema,
  admissionReasonSchema,
  STUDENT_DOCUMENT_MAX_BYTES,
  studentDocumentUploadSchema,
  uuidv7,
} from "@educore/shared";
import { FileRefused, saveFile } from "@educore/storage";
import type { Tx } from "@educore/db";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam, isoDay } from "../../http/params.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";
import { fileLink } from "../files/links.js";
import { studentScope, teacherSectionIds } from "./routes.js";

type AdmissionStatus = "draft" | "submitted" | "incomplete" | "approved" | "rejected";
const OPEN: AdmissionStatus[] = ["draft", "submitted", "incomplete"];

const applicantName = (a: unknown) => {
  const p = a as { firstName?: string; lastName?: string };
  return `${p.firstName ?? ""} ${p.lastName ?? ""}`.trim();
};

async function admissionOr404(ctx: RequestCtx, id: string) {
  const adm = await ctx.tx.admissions.findUnique({ where: { id } });
  if (!adm) throw new AppError("NOT_FOUND");
  return adm;
}

async function setStatus(
  ctx: RequestCtx,
  adm: { id: string; status: string },
  status: AdmissionStatus,
  reason: string | null,
  action: string,
) {
  await ctx.tx.admissions.update({
    where: { id: adm.id },
    data: { status, reason },
  });
  await audit(ctx, {
    action,
    targetType: "admission",
    targetId: adm.id,
    diff: { before: adm.status, after: status, ...(reason ? { reason } : {}) },
  });
}

/** STU-03: students that look like this one — same name and birth date, or same guardian phone. */
async function duplicatesOf(
  tx: Tx,
  first: string,
  last: string,
  dob: string,
  phones: string[],
  excludeId?: string,
) {
  const name = `${first} ${last}`;
  const rows = await tx.$queryRaw<
    { id: string; admission_number: string; first_name: string; last_name: string }[]
  >`
    SELECT s.id, s.admission_number, s.first_name, s.last_name FROM students s
    WHERE s.id IS DISTINCT FROM ${excludeId ?? null}::uuid
      AND ((s.date_of_birth = ${dob}::date AND similarity(s.search_name, lower(immutable_unaccent(${name}))) >= 0.6)
       OR EXISTS (SELECT 1 FROM student_guardians sg JOIN guardians g ON g.id = sg.guardian_id
                  WHERE sg.student_id = s.id AND g.phone = ANY(${phones}::text[])
                    AND similarity(s.search_name, lower(immutable_unaccent(${name}))) >= 0.6))
    LIMIT 5`;
  return rows.map((r) => ({
    studentId: r.id,
    admissionNumber: r.admission_number,
    name: `${r.first_name} ${r.last_name}`,
  }));
}

/** Documents are for whole-school staff and a teacher's own students — never billing-only. */
async function documentAccess(ctx: RequestCtx, studentId: string) {
  const access = await studentScope(ctx);
  if (access.scope === "billing") throw new AppError("FORBIDDEN");
  if (access.scope === "own") {
    const year = await ctx.tx.academicYears.findFirst({ where: { status: "current" } });
    const enr = year
      ? await ctx.tx.enrollments.findFirst({
          where: { student_id: studentId, year_id: year.id, status: "active" },
          select: { section_id: true },
        })
      : null;
    const mine = await teacherSectionIds(ctx.tx, ctx.membership!.id);
    if (!enr || !mine.includes(enr.section_id)) throw new AppError("NOT_FOUND");
  }
}

export const admissionRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/admissions",
    feature: "core",
    permission: "admission.manage",
    query: admissionQuerySchema,
    summary: "List applications by status (STU-02)",
    handler: async (ctx, { query }) => {
      const rows = await ctx.tx.admissions.findMany({
        where: {
          ...(query.status ? { status: query.status } : {}),
          ...(query.classId ? { applied_class_id: query.classId } : {}),
        },
        orderBy: { created_at: "desc" },
        take: query.limit,
      });
      const classes = await ctx.tx.classes.findMany({
        where: { id: { in: [...new Set(rows.map((r) => r.applied_class_id))] } },
        select: { id: true, name: true },
      });
      return {
        body: {
          data: rows.map((r) => {
            const a = r.applicant as {
              firstName?: string;
              middleName?: string;
              lastName?: string;
              dateOfBirth?: string;
              guardians?: { fullName?: string; phone?: string }[];
            };
            return {
              id: r.id,
              status: r.status,
              reason: r.reason,
              studentId: r.student_id,
              firstName: a.firstName ?? "",
              middleName: a.middleName ?? null,
              lastName: a.lastName ?? "",
              dateOfBirth: a.dateOfBirth ?? null,
              className: classes.find((c) => c.id === r.applied_class_id)?.name ?? "",
              guardianCount: a.guardians?.length ?? 0,
              createdAt: r.created_at.toISOString(),
              applicant: r.applicant,
            };
          }),
        },
      };
    },
  }),
  route({
    method: "patch",
    path: "/admissions/:id",
    feature: "core",
    permission: "admission.manage",
    body: admissionCreateSchema,
    summary: "Edit an application that is not yet decided (STU-02)",
    handler: async (ctx, { params, body }) => {
      const id = idParam(params);
      const adm = await admissionOr404(ctx, id);
      if (!OPEN.includes(adm.status as AdmissionStatus)) throw new AppError("INVALID_STATE");
      const cls = await ctx.tx.classes.findUnique({ where: { id: body.appliedClassId } });
      if (!cls) throw new AppError("VALIDATION_FAILED", { fields: { appliedClassId: "Choose a class" } });
      await ctx.tx.admissions.update({
        where: { id },
        data: { applicant: body, applied_class_id: body.appliedClassId },
      });
      await audit(ctx, {
        action: "admission.update",
        targetType: "admission",
        targetId: id,
        diff: {
          before: { name: applicantName(adm.applicant) },
          after: { name: applicantName(body) },
        },
      });
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/admissions/:id/submit",
    feature: "core",
    permission: "admission.manage",
    summary: "Submit an application, or resubmit one sent back as incomplete (STU-02)",
    handler: async (ctx, { params }) => {
      const adm = await admissionOr404(ctx, idParam(params));
      if (adm.status !== "draft" && adm.status !== "incomplete") throw new AppError("INVALID_STATE");
      await setStatus(ctx, adm, "submitted", null, "admission.submit");
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/admissions/:id/mark-incomplete",
    feature: "core",
    permission: "admission.manage",
    body: admissionReasonSchema,
    summary: "Mark an application incomplete with a reason (STU-02)",
    handler: async (ctx, { params, body }) => {
      const adm = await admissionOr404(ctx, idParam(params));
      if (adm.status !== "submitted") throw new AppError("INVALID_STATE");
      await setStatus(ctx, adm, "incomplete", body.reason, "admission.incomplete");
      return { body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/admissions/:id/reject",
    feature: "core",
    permission: "admission.manage",
    body: admissionReasonSchema,
    summary: "Reject an application with a reason (STU-02)",
    handler: async (ctx, { params, body }) => {
      const adm = await admissionOr404(ctx, idParam(params));
      if (!OPEN.includes(adm.status as AdmissionStatus)) throw new AppError("INVALID_STATE");
      await setStatus(ctx, adm, "rejected", body.reason, "admission.reject");
      return { body: { ok: true } };
    },
  }),
  route({
    method: "get",
    path: "/students/:id/duplicates",
    feature: "core",
    permission: "student.write",
    summary: "Likely duplicates of a student: same name and birth date, or same guardian phone (STU-03)",
    handler: async (ctx, { params }) => {
      const id = idParam(params);
      const s = await ctx.tx.students.findUnique({ where: { id } });
      if (!s) throw new AppError("NOT_FOUND");
      const links = await ctx.tx.studentGuardians.findMany({
        where: { student_id: id, revoked_at: null },
        select: { guardian_id: true },
      });
      const guardians = await ctx.tx.guardians.findMany({
        where: { id: { in: links.map((l) => l.guardian_id) } },
        select: { phone: true },
      });
      const duplicates = await duplicatesOf(
        ctx.tx,
        s.first_name,
        s.last_name,
        isoDay(s.date_of_birth),
        guardians.map((g) => g.phone),
        id,
      );
      return { body: { data: duplicates } };
    },
  }),
  route({
    method: "get",
    path: "/students/:id/documents",
    feature: "core",
    permission: "student.read",
    summary: "Documents kept for a student (STU-05)",
    handler: async (ctx, { params }) => {
      const id = idParam(params);
      const s = await ctx.tx.students.findUnique({ where: { id } });
      if (!s) throw new AppError("NOT_FOUND");
      await documentAccess(ctx, id);
      const docs = await ctx.tx.studentDocuments.findMany({
        where: { student_id: id },
        orderBy: { created_at: "desc" },
      });
      return {
        body: {
          data: docs.map((d) => ({
            id: d.id,
            type: d.type,
            createdAt: d.created_at.toISOString(),
            createdBy: d.created_by,
          })),
        },
      };
    },
  }),
  route({
    method: "post",
    path: "/students/:id/documents",
    feature: "core",
    permission: "student.write",
    body: studentDocumentUploadSchema,
    summary: "Upload a document, PDF or JPEG up to 5 MB (STU-05)",
    handler: async (ctx, { params, body }) => {
      const studentId = idParam(params);
      const s = await ctx.tx.students.findUnique({ where: { id: studentId } });
      if (!s) throw new AppError("NOT_FOUND");
      const data = Buffer.from(body.data, "base64");
      if (data.length > STUDENT_DOCUMENT_MAX_BYTES) throw new AppError("PAYLOAD_TOO_LARGE");
      let saved;
      try {
        saved = await saveFile(ctx.tx, ctx.services.files, {
          schoolId: ctx.school!.id,
          data,
          kind: "student_document",
          allow: ["pdf", "jpeg"],
          scan: "not_scanned",
          createdBy: ctx.user!.id,
          now: ctx.services.now(),
        });
      } catch (e) {
        if (e instanceof FileRefused)
          throw new AppError("VALIDATION_FAILED", {
            fields: { data: "Use a PDF or JPEG photo up to 5 MB" },
          });
        throw e;
      }
      const doc = await ctx.tx.studentDocuments.create({
        data: {
          id: uuidv7(),
          school_id: ctx.school!.id,
          student_id: studentId,
          type: body.type,
          file_id: saved.id,
          created_by: ctx.user!.id,
        },
      });
      await audit(ctx, {
        action: "student.document",
        targetType: "student",
        targetId: studentId,
        diff: { documentId: doc.id, type: body.type },
      });
      return { status: 201, body: { id: doc.id } };
    },
  }),
  route({
    method: "get",
    path: "/students/:id/documents/:documentId/download",
    feature: "core",
    permission: "student.read",
    summary: "A 5-minute download link for a student's document (STU-05, D67)",
    handler: async (ctx, { params }) => {
      const studentId = idParam(params);
      const documentId = idParam(params, "documentId");
      const s = await ctx.tx.students.findUnique({ where: { id: studentId } });
      if (!s) throw new AppError("NOT_FOUND");
      await documentAccess(ctx, studentId);
      const doc = await ctx.tx.studentDocuments.findFirst({
        where: { id: documentId, student_id: studentId },
      });
      if (!doc) throw new AppError("NOT_FOUND");
      const link = await fileLink(ctx, doc.file_id, `${s.first_name} ${s.last_name} ${doc.type}`);
      await audit(ctx, {
        action: "student.document.download",
        targetType: "student",
        targetId: studentId,
        diff: { documentId: doc.id, type: doc.type },
      });
      return { body: link };
    },
  }),
];
