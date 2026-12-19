// The site lookup for the sign-in page, and each school's sign-in branding (D72;
// docs/domain-management.md sections 4 and 6).
import { setContext, type Tx } from "@educore/db";
import {
  BRAND_COLOR_KEYS,
  brandingUpdateSchema,
  DEFAULT_BRANDING,
  LOGIN_TEMPLATES,
  LOGO_MAX_BYTES,
  LOGO_MAX_PIXELS,
  logoUploadSchema,
  type BrandColor,
  type LoginBranding,
  type LoginTemplate,
} from "@educore/shared";
import { detectType, FileRefused, saveFile } from "@educore/storage";
import { z } from "zod";
import { audit } from "../../audit/audit.js";
import { AppError } from "../../http/errors.js";
import { route, type RequestCtx, type RouteDef } from "../../http/registry.js";

/** The school's branding, or the defaults. Reads under RLS: `app.school_id` must already be set. */
export async function loadBranding(tx: Tx): Promise<LoginBranding> {
  const row = await tx.schoolBranding.findFirst();
  if (!row) return DEFAULT_BRANDING;
  return {
    template: (LOGIN_TEMPLATES as readonly string[]).includes(row.template)
      ? (row.template as LoginTemplate)
      : DEFAULT_BRANDING.template,
    color: (BRAND_COLOR_KEYS as string[]).includes(row.color) ? (row.color as BrandColor) : "green",
    welcomeTitle: row.welcome_title,
    welcomeMessage: row.welcome_message,
    showMotto: row.show_motto,
  };
}

/** Width and height read from a PNG or JPEG header; null when it cannot be read. */
export function imageSize(b: Buffer): { width: number; height: number } | null {
  const type = detectType(b);
  if (type === "png") {
    if (b.length < 24 || b.toString("latin1", 12, 16) !== "IHDR") return null;
    return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  }
  if (type === "jpeg") {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return null;
      const marker = b[i + 1]!;
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
        i += 2;
        continue;
      }
      const len = b.readUInt16BE(i + 2);
      // SOF0–SOF15 except DHT (C4), JPG (C8) and DAC (CC) carry the frame size.
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker))
        return { height: b.readUInt16BE(i + 5), width: b.readUInt16BE(i + 7) };
      i += 2 + len;
    }
  }
  return null;
}

/** The public view of a school for its sign-in page. Reads branding with the school's RLS context. */
async function publicSchool(ctx: RequestCtx, schoolId: string) {
  const school = await ctx.tx.schools.findUnique({
    where: { id: schoolId },
    select: { name: true, motto: true, logo_file_id: true },
  });
  if (!school) throw new AppError("SITE_NOT_FOUND");
  await setContext(ctx.tx, { schoolId });
  const branding = await loadBranding(ctx.tx);
  await setContext(ctx.tx, { schoolId: null });
  return {
    name: school.name,
    motto: branding.showMotto ? school.motto : null,
    hasLogo: !!school.logo_file_id,
    ...branding,
  };
}

const settingsAddresses = async (ctx: RequestCtx) => {
  const rows = await ctx.tx.schoolDomains.findMany({
    where: { school_id: ctx.school!.id, kind: "subdomain" },
    orderBy: { created_at: "asc" },
    select: { label: true, status: true, is_primary: true },
  });
  return rows
    .filter((r) => r.status === "active" || r.status === "disabled")
    .map((r) => ({
      address: ctx.services.sites.addressOf(r.label!),
      status: r.status,
      primary: r.is_primary,
    }));
};

export const siteRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/site",
    feature: "public",
    permission: "public",
    anyHost: true,
    summary: "Which site this address is, and the school's sign-in branding (D72)",
    handler: async (ctx) => {
      const s = ctx.site;
      if (s.kind === "school")
        return { body: { kind: "school", school: await publicSchool(ctx, s.schoolId) } };
      // A paused school shows a plain message: no name, no branding.
      return { body: { kind: s.kind } };
    },
  }),
  route({
    method: "get",
    path: "/site/logo",
    feature: "public",
    permission: "public",
    summary: "The logo of the school found from this address; the only file served without sign-in (D72)",
    handler: async (ctx) => {
      if (ctx.site.kind !== "school") throw new AppError("NOT_FOUND");
      const schoolId = ctx.site.schoolId;
      const school = await ctx.tx.schools.findUnique({
        where: { id: schoolId },
        select: { logo_file_id: true },
      });
      if (!school?.logo_file_id) throw new AppError("NOT_FOUND");
      await setContext(ctx.tx, { schoolId });
      const file = await ctx.tx.files.findFirst({ where: { id: school.logo_file_id } });
      if (!file || (file.mime !== "image/png" && file.mime !== "image/jpeg")) throw new AppError("NOT_FOUND");
      const data = await ctx.services.files.get(file.storage_key);
      return {
        body: null,
        file: {
          data,
          contentType: file.mime,
          filename: file.mime === "image/png" ? "logo.png" : "logo.jpg",
          inline: true,
          cacheSeconds: 300,
        },
      };
    },
  }),
];

export const brandingRoutes: RouteDef[] = [
  route({
    method: "get",
    path: "/school/branding",
    feature: "core",
    permission: "school.settings.manage",
    summary: "This school's sign-in branding and its addresses (D72)",
    handler: async (ctx) => {
      const school = await ctx.tx.schools.findUniqueOrThrow({
        where: { id: ctx.school!.id },
        select: { name: true, motto: true, logo_file_id: true },
      });
      return {
        body: {
          branding: await loadBranding(ctx.tx),
          school: { name: school.name, motto: school.motto, hasLogo: !!school.logo_file_id },
          addresses: await settingsAddresses(ctx),
        },
      };
    },
  }),
  route({
    method: "put",
    path: "/school/branding",
    feature: "core",
    permission: "school.settings.manage",
    body: brandingUpdateSchema,
    summary: "Change the sign-in layout, colour, welcome text and motto setting (D72)",
    handler: async (ctx, { body }) => {
      const before = await loadBranding(ctx.tx);
      const { reason, ...after } = body;
      const data = {
        template: after.template,
        color: after.color,
        welcome_title: after.welcomeTitle,
        welcome_message: after.welcomeMessage,
        show_motto: after.showMotto,
        updated_by: ctx.user!.id,
      };
      await ctx.tx.schoolBranding.upsert({
        where: { school_id: ctx.school!.id },
        create: { school_id: ctx.school!.id, created_by: ctx.user!.id, ...data },
        update: data,
      });
      await audit(ctx, {
        action: "branding.update",
        targetType: "school",
        targetId: ctx.school!.id,
        reason,
        diff: { before, after },
      });
      return { body: { branding: after } };
    },
  }),
  route({
    method: "post",
    path: "/school/branding/logo",
    feature: "core",
    permission: "school.settings.manage",
    body: logoUploadSchema,
    summary: "Upload the school logo shown on the sign-in page (PNG or JPEG, 300 KB; D72)",
    handler: async (ctx, { body }) => {
      const data = Buffer.from(body.data, "base64");
      if (data.length > LOGO_MAX_BYTES) throw new AppError("PAYLOAD_TOO_LARGE");
      const size = imageSize(data);
      if (
        !size ||
        size.width < 1 ||
        size.height < 1 ||
        size.width > LOGO_MAX_PIXELS ||
        size.height > LOGO_MAX_PIXELS
      )
        throw new AppError("VALIDATION_FAILED", {
          fields: { data: "Use a PNG or JPEG up to 1024 × 1024 pixels" },
        });
      let saved;
      try {
        saved = await saveFile(ctx.tx, ctx.services.files, {
          schoolId: ctx.school!.id,
          data,
          kind: "logo",
          allow: ["png", "jpeg"],
          scan: "image_checked",
          createdBy: ctx.user!.id,
          now: ctx.services.now(),
        });
      } catch (e) {
        if (e instanceof FileRefused)
          throw new AppError("VALIDATION_FAILED", { fields: { data: "Use a PNG or JPEG under 300 KB" } });
        throw e;
      }
      await ctx.tx.schools.update({ where: { id: ctx.school!.id }, data: { logo_file_id: saved.id } });
      await audit(ctx, {
        action: "branding.logo_set",
        targetType: "file",
        targetId: saved.id,
        reason: body.reason,
      });
      return { status: 201, body: { ok: true } };
    },
  }),
  route({
    method: "post",
    path: "/school/branding/logo/remove",
    feature: "core",
    permission: "school.settings.manage",
    body: z.object({ reason: z.string().trim().min(5).max(300) }).strict(),
    summary: "Remove the school logo from the sign-in page (D72)",
    handler: async (ctx, { body }) => {
      const s = await ctx.tx.schools.findUniqueOrThrow({
        where: { id: ctx.school!.id },
        select: { logo_file_id: true },
      });
      if (!s.logo_file_id) throw new AppError("INVALID_STATE");
      await ctx.tx.schools.update({ where: { id: ctx.school!.id }, data: { logo_file_id: null } });
      await audit(ctx, {
        action: "branding.logo_removed",
        targetType: "file",
        targetId: s.logo_file_id,
        reason: body.reason,
      });
      return { body: { ok: true } };
    },
  }),
];
