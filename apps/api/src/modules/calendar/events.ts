// Calendar events: school activities, meetings, deadlines, etc.
/* eslint-disable @typescript-eslint/no-explicit-any */
import { z } from "zod";
import { hasPermission, uuidv7 } from "@educore/shared";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { idParam } from "../../http/params.js";
import { route, type RouteDef } from "../../http/registry.js";

const eventCategorySchema = z.enum([
  "academic",
  "general",
  "exam",
  "holiday",
  "meeting",
  "deadline",
  "event",
  "other",
]);

const eventCreateSchema = z
  .object({
    title: z.string().min(1).max(255),
    description: z.string().optional(),
    category: eventCategorySchema.default("general"),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    location: z.string().max(255).optional(),
    allDay: z.boolean().default(false),
    isPublic: z.boolean().default(true),
    audience: z.enum(["school", "staff", "teachers", "parents", "students", "class", "section"]).optional(),
    classId: z.string().uuid().optional(),
    sectionId: z.string().uuid().optional(),
    recurrenceRule: z.enum(["daily", "weekly", "monthly", "yearly", "none"]).optional(),
  })
  .strict()
  .refine((data) => data.startDate <= data.endDate, {
    message: "End date must be on or after start date",
    path: ["endDate"],
  })
  .refine(
    (data) => {
      if (!data.allDay && data.startTime && data.endTime) {
        return data.startTime < data.endTime;
      }
      return true;
    },
    { message: "End time must be after start time", path: ["endTime"] },
  );

const eventUpdateSchema = z
  .object({
    title: z.string().min(1).max(255).optional(),
    description: z.string().optional(),
    category: eventCategorySchema.optional(),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    startTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    endTime: z.string().regex(/^\d{2}:\d{2}$/).optional(),
    location: z.string().max(255).optional(),
    allDay: z.boolean().optional(),
    isPublic: z.boolean().optional(),
    audience: z.enum(["school", "staff", "teachers", "parents", "students", "class", "section"]).optional(),
    classId: z.string().uuid().optional(),
    sectionId: z.string().uuid().optional(),
    recurrenceRule: z.enum(["daily", "weekly", "monthly", "yearly", "none"]).optional(),
  })
  .strict()
  .superRefine((data, ctx) => {
    if (data.startDate && data.endDate && data.startDate > data.endDate) {
      ctx.addIssue({ code: "custom", message: "End date must be on or after start date", path: ["endDate"] });
    }
    if (!data.allDay && data.startTime && data.endTime && data.startTime >= data.endTime) {
      ctx.addIssue({ code: "custom", message: "End time must be after start time", path: ["endTime"] });
    }
  });

const d = (iso: string) => new Date(`${iso}T00:00:00Z`);
const day = (v: Date) => v.toISOString().slice(0, 10);
const timeValue = (value: string) => new Date(`1970-01-01T${value.length === 5 ? `${value}:00` : value}Z`);
const timePart = (value: unknown): string | null => {
  if (!value) return null;
  if (value instanceof Date) {
    return `${String(value.getUTCHours()).padStart(2, "0")}:${String(value.getUTCMinutes()).padStart(2, "0")}`;
  }
  return String(value).slice(0, 5);
};

function canManageCalendar(ctx: any): boolean {
  const roleCodes = ctx.membership?.roleCodes ?? [];
  return (
    roleCodes.some((code: string) => ["owner", "principal", "vice_principal"].includes(code)) ||
    hasPermission(ctx.perms, "academic.setup", "all")
  );
}

function isOwnedBy(ctx: any, event: any): boolean {
  return event.created_by === ctx.user?.id;
}

function addDays(iso: string, days: number): string {
  const x = new Date(`${iso}T00:00:00Z`);
  x.setUTCDate(x.getUTCDate() + days);
  return day(x);
}

function addMonths(iso: string, months: number): string {
  const x = new Date(`${iso}T00:00:00Z`);
  x.setUTCMonth(x.getUTCMonth() + months);
  return day(x);
}

function expandRecurring(event: any, startDate?: string, endDate?: string): any[] {
  const rule = event.recurrence_rule as string | null;
  if (!rule || rule === "none") return [event];
  const windowStart = startDate ?? day(event.start_date);
  const windowEnd = endDate ?? day(event.end_date);
  const out: any[] = [];
  let cursor = day(event.start_date);
  const duration = Math.max(
    0,
    Math.round((new Date(`${day(event.end_date)}T00:00:00Z`).getTime() - new Date(`${cursor}T00:00:00Z`).getTime()) / 86400000),
  );
  const limit = 400;
  for (let i = 0; i < limit; i++) {
    if (cursor > windowEnd) break;
    const occurrenceEnd = duration === 0 ? cursor : addDays(cursor, duration);
    if (occurrenceEnd >= windowStart) {
      out.push({ ...event, start_date: d(cursor), end_date: d(occurrenceEnd), id: `${event.id}:${cursor}` });
    }
    if (rule === "daily") cursor = addDays(cursor, 1);
    else if (rule === "weekly") cursor = addDays(cursor, 7);
    else if (rule === "monthly") cursor = addMonths(cursor, 1);
    else if (rule === "yearly") cursor = addMonths(cursor, 12);
    else break;
  }
  return out;
}

// GET /calendar/events - List events in a date range
async function listEvents(ctx: any, query: any) {
  const { startDate, endDate, category, audience, classId, sectionId } = query;
  const where: any = {
    school_id: ctx.school!.id,
  };

  if (startDate && endDate) {
    where.OR = [
      { start_date: { gte: d(startDate), lte: d(endDate) } },
      { end_date: { gte: d(startDate), lte: d(endDate) } },
      { start_date: { lte: d(startDate) }, end_date: { gte: d(endDate) } },
    ];
  }

  if (category) {
    where.category = category;
  }
  if (audience) where.audience = audience;
  if (classId) where.class_id = classId;
  if (sectionId) where.section_id = sectionId;

  // Filter by visibility based on user role
  const isStaff = ctx.membership?.roleCodes?.some((code: string) =>
    ["owner", "principal", "vice_principal", "teacher", "registrar", "finance_officer"].includes(code),
  );
  if (!isStaff) {
    where.is_public = true;
  }

  const records = await ctx.tx.calendarEvents.findMany({
    where,
    orderBy: [{ start_date: "asc" }, { start_time: "asc" }],
  });
  const events = records.flatMap((e: any) => expandRecurring(e, startDate, endDate));
  const mapped = events.map((e: any) => ({
    id: e.id,
    title: e.title,
    description: e.description,
    category: e.category,
    startDate: day(e.start_date),
    endDate: day(e.end_date),
    startTime: timePart(e.start_time),
    endTime: timePart(e.end_time),
    location: e.location,
    allDay: e.all_day,
    isPublic: e.is_public,
    audience: e.audience,
    classId: e.class_id,
    sectionId: e.section_id,
    recurrenceRule: e.recurrence_rule,
    type: "event",
  }));
  if (!records.length || startDate || endDate) {
    const academic = await getAcademicCalendar(ctx, { startDate, endDate });
    const academicData = academic.body.data as any[];
    const merged = [...mapped];
    for (const event of academicData) {
      if (!merged.some((e) => e.type === event.type && e.startDate === event.startDate && e.title === event.title)) {
        merged.push(event);
      }
    }
    return merged.sort((a, b) => a.startDate.localeCompare(b.startDate));
  }
  return mapped;
}

// GET /calendar/events/:id - Get a single event
async function getEvent(ctx: any, params: any) {
  const event = await ctx.tx.calendarEvents.findFirst({
    where: { id: idParam(params), school_id: ctx.school!.id },
  });
  if (!event) throw new AppError("NOT_FOUND");

  // Check visibility
  const isStaff = ctx.membership?.roleCodes?.some((code: string) =>
    ["owner", "principal", "vice_principal", "teacher", "registrar", "finance_officer"].includes(code),
  );
  if (!event.is_public && !isStaff) throw new AppError("FORBIDDEN");

  return {
    id: event.id,
    title: event.title,
    description: event.description,
    category: event.category,
    startDate: day(event.start_date),
    endDate: day(event.end_date),
    startTime: timePart(event.start_time),
    endTime: timePart(event.end_time),
    location: event.location,
    allDay: event.all_day,
    isPublic: event.is_public,
    audience: event.audience,
    classId: event.class_id,
    sectionId: event.section_id,
    recurrenceRule: event.recurrence_rule,
    createdAt: event.created_at.toISOString(),
  };
}

async function rejectConflict(ctx: any, body: any, exceptId?: string) {
  if (body.allDay) return;
  if (!body.startTime || !body.endTime) return;
  const candidates = await ctx.tx.calendarEvents.findMany({
    where: {
      school_id: ctx.school!.id,
      id: exceptId ? { not: exceptId } : undefined,
      start_date: { lte: d(body.endDate) },
      end_date: { gte: d(body.startDate) },
    },
  });
  const conflict = candidates.find((e: any) => {
    if (e.all_day) return false;
    const sameScope =
      (!body.sectionId && !body.classId) ||
      (!!body.sectionId && e.section_id === body.sectionId) ||
      (!!body.classId && e.class_id === body.classId) ||
      (!!body.location && e.location === body.location);
    if (!sameScope || !e.start_time || !e.end_time) return false;
    const existingStart = timePart(e.start_time);
    const existingEnd = timePart(e.end_time);
    if (!existingStart || !existingEnd) return false;
    return body.startTime < existingEnd && body.endTime > existingStart;
  });
  if (conflict)
    throw new AppError("VALIDATION_FAILED", {
      fields: { startTime: `Scheduling conflict with "${conflict.title}"` },
    });
}

// POST /calendar/events - Create a new event
async function createEvent(ctx: any, body: any) {
  const roleCodes = ctx.membership?.roleCodes ?? [];
  const staffManager = roleCodes.some((code: string) => ["owner", "principal", "vice_principal"].includes(code));
  if (
    !staffManager &&
    !canManageCalendar(ctx) &&
    !hasPermission(ctx.perms, "grades.enter", "own") &&
    !hasPermission(ctx.perms, "attendance.mark", "own")
  )
    throw new AppError("FORBIDDEN");
  await rejectConflict(ctx, body);
  const id = uuidv7();
  const event = await ctx.tx.calendarEvents.create({
    data: {
      id,
      school_id: ctx.school!.id,
      title: body.title,
      description: body.description ?? null,
      category: body.category,
      start_date: d(body.startDate),
      end_date: d(body.endDate),
      start_time: body.startTime ? timeValue(body.startTime) : null,
      end_time: body.endTime ? timeValue(body.endTime) : null,
      location: body.location ?? null,
      all_day: body.allDay,
      is_public: body.isPublic,
      audience: body.audience ?? "school",
      class_id: body.classId ?? null,
      section_id: body.sectionId ?? null,
      recurrence_rule: body.recurrenceRule ?? "none",
      created_by: ctx.user!.id,
    },
  });

  await audit(ctx, {
    action: "calendar_event.create",
    targetType: "calendar_event",
    targetId: id,
    diff: body,
  });

  return {
    status: 201,
    body: { id: event.id },
  };
}

// PATCH /calendar/events/:id - Update an event
async function updateEvent(ctx: any, params: any, body: any) {
  const event = await ctx.tx.calendarEvents.findFirst({
    where: { id: idParam(params), school_id: ctx.school!.id },
  });
  if (!event) throw new AppError("NOT_FOUND");
  if (!canManageCalendar(ctx) && !isOwnedBy(ctx, event))
    throw new AppError("FORBIDDEN");

  const updateData: any = {};
  if (body.title !== undefined) updateData.title = body.title;
  if (body.description !== undefined) updateData.description = body.description;
  if (body.category !== undefined) updateData.category = body.category;
  if (body.startDate !== undefined) updateData.start_date = d(body.startDate);
  if (body.endDate !== undefined) updateData.end_date = d(body.endDate);
  if (body.startTime !== undefined) updateData.start_time = body.startTime ? timeValue(body.startTime) : null;
  if (body.endTime !== undefined) updateData.end_time = body.endTime ? timeValue(body.endTime) : null;
  if (body.location !== undefined) updateData.location = body.location;
  if (body.allDay !== undefined) updateData.all_day = body.allDay;
  if (body.isPublic !== undefined) updateData.is_public = body.isPublic;
  if (body.audience !== undefined) updateData.audience = body.audience;
  if (body.classId !== undefined) updateData.class_id = body.classId ?? null;
  if (body.sectionId !== undefined) updateData.section_id = body.sectionId ?? null;
  if (body.recurrenceRule !== undefined) updateData.recurrence_rule = body.recurrenceRule;

  await rejectConflict(
    ctx,
    {
      allDay: updateData.all_day ?? event.all_day,
      startDate: updateData.start_date ? day(updateData.start_date) : day(event.start_date),
      endDate: updateData.end_date ? day(updateData.end_date) : day(event.end_date),
      startTime: updateData.start_time ? timePart(updateData.start_time) : timePart(event.start_time),
      endTime: updateData.end_time ? timePart(updateData.end_time) : timePart(event.end_time),
      location: updateData.location ?? event.location,
      classId: updateData.class_id ?? event.class_id,
      sectionId: updateData.section_id ?? event.section_id,
    },
    event.id,
  );

  await ctx.tx.calendarEvents.update({
    where: { id: idParam(params) },
    data: updateData,
  });

  await audit(ctx, {
    action: "calendar_event.update",
    targetType: "calendar_event",
    targetId: idParam(params),
    diff: body,
  });

  return { body: { ok: true } };
}

// DELETE /calendar/events/:id - Delete an event
async function deleteEvent(ctx: any, params: any) {
  const event = await ctx.tx.calendarEvents.findFirst({
    where: { id: idParam(params), school_id: ctx.school!.id },
  });
  if (!event) throw new AppError("NOT_FOUND");
  if (!canManageCalendar(ctx) && !isOwnedBy(ctx, event))
    throw new AppError("FORBIDDEN");

  await ctx.tx.calendarEvents.delete({
    where: { id: idParam(params) },
  });

  await audit(ctx, {
    action: "calendar_event.delete",
    targetType: "calendar_event",
    targetId: idParam(params),
  });

  return { body: { ok: true } };
}

// GET /calendar/academic - Get academic calendar events (semesters, days off, etc.)
async function getAcademicCalendar(ctx: any, query: any) {
  const { startDate, endDate } = query;
  const currentYear = await ctx.tx.academicYears.findFirst({
    where: { status: "current" },
  });

  if (!currentYear) {
    return { body: { data: [] } };
  }

  const where: any = { year_id: currentYear.id };

  // Get semesters
  const semesters = await ctx.tx.semesters.findMany({
    where,
    orderBy: [{ sequence: "asc" }],
  });

  // Get days off
  const daysOffWhere: any = { year_id: currentYear.id };
  if (startDate && endDate) {
    daysOffWhere.date = { gte: d(startDate), lte: d(endDate) };
  }
  const daysOff = await ctx.tx.calendarDaysOff.findMany({
    where: daysOffWhere,
    orderBy: [{ date: "asc" }],
  });

  // Get marking periods
  const periods = await ctx.tx.markingPeriods.findMany({
    where: { semester_id: { in: semesters.map((s: any) => s.id) } },
    orderBy: [{ semester_id: "asc" }, { sequence: "asc" }],
  });

  const events = [
    ...semesters.map((s: any) => ({
      id: `semester-${s.id}`,
      title: s.name,
      description: "Academic semester",
      category: "academic",
      startDate: day(s.starts_on),
      endDate: day(s.ends_on),
      startTime: null,
      endTime: null,
      location: null,
      allDay: true,
      isPublic: true,
      type: "semester",
    })),
    ...daysOff.map((d: any) => ({
      id: `dayoff-${d.id}`,
      title: d.label,
      description: "School holiday",
      category: "holiday",
      startDate: day(d.date),
      endDate: day(d.date),
      startTime: null,
      endTime: null,
      location: null,
      allDay: true,
      isPublic: true,
      type: "day_off",
    })),
    ...periods.map((p: any) => ({
      id: `period-${p.id}`,
      title: p.name,
      description: "Marking period",
      category: "academic",
      startDate: day(p.starts_on),
      endDate: day(p.ends_on),
      startTime: null,
      endTime: null,
      location: null,
      allDay: true,
      isPublic: true,
      type: "period",
    })),
  ];

  return { body: { data: events } };
}

export const calendarRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/calendar/events",
    feature: "core",
    permission: "signed_in",
    query: z
      .object({
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        category: z.string().optional(),
        audience: z.enum(["school", "staff", "teachers", "parents", "students", "class", "section"]).optional(),
        classId: z.string().uuid().optional(),
        sectionId: z.string().uuid().optional(),
      })
      .strict(),
    summary: "List calendar events in a date range",
    handler: async (ctx, { query }) => ({ body: { data: await listEvents(ctx, query) } }),
  }),
  route({
    method: "get",
    path: "/calendar/events/:id",
    feature: "core",
    permission: "signed_in",
    summary: "Get a single calendar event",
    handler: async (ctx, { params }) => ({ body: await getEvent(ctx, params) }),
  }),
  route({
    method: "post",
    path: "/calendar/events",
    feature: "core",
    permission: "signed_in",
    body: eventCreateSchema,
    summary: "Create a new calendar event",
    handler: async (ctx, { body }) => await createEvent(ctx, body),
  }),
  route({
    method: "patch",
    path: "/calendar/events/:id",
    feature: "core",
    permission: "signed_in",
    body: eventUpdateSchema,
    summary: "Update a calendar event",
    handler: async (ctx, { params, body }) => await updateEvent(ctx, params, body),
  }),
  route({
    method: "delete",
    path: "/calendar/events/:id",
    feature: "core",
    permission: "signed_in",
    summary: "Delete a calendar event",
    handler: async (ctx, { params }) => await deleteEvent(ctx, params),
  }),
  route({
    method: "get",
    path: "/calendar/academic",
    feature: "core",
    permission: "signed_in",
    query: z
      .object({
        startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
      })
      .strict(),
    summary: "Get academic calendar events (semesters, days off, periods)",
    handler: async (ctx, { query }) => await getAcademicCalendar(ctx, query),
  }),
];
