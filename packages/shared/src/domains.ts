// School web addresses and sign-in branding (D72; docs/domain-management.md).
// Pure functions shared by the API, the web app, the seed and the report script.
import { z } from "zod";

/** Custom domains (a school's own domain) come in a later release. Not an env setting on purpose. */
export const CUSTOM_DOMAINS_RELEASED = false;

/** Labels no school may use. Keep equal to backfill_school_subdomains() in the migration. */
export const RESERVED_LABELS: readonly string[] = [
  "www",
  "app",
  "api",
  "admin",
  "platform",
  "status",
  "staging",
  "dev",
  "test",
  "demo",
  "mail",
  "smtp",
  "imap",
  "pop",
  "ftp",
  "ns1",
  "ns2",
  "cdn",
  "static",
  "assets",
  "files",
  "help",
  "support",
  "docs",
  "blog",
  "login",
  "signin",
  "auth",
  "portal",
  "billing",
  "educore",
  "root",
  "internal",
  "m",
  "monitor",
];

const LABEL_RE = /^[a-z0-9]([a-z0-9-]{1,61}[a-z0-9])$/;
const DNS_LABEL_RE = /^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?$/;

export type LabelProblem = "invalid" | "reserved";

/** Why a subdomain label cannot be used, or null when it is fine (uniqueness is checked by the database). */
export function labelProblem(label: string): LabelProblem | null {
  if (!LABEL_RE.test(label) || label.slice(2, 4) === "--") return "invalid";
  if (RESERVED_LABELS.includes(label)) return "reserved";
  return null;
}

/** A label to suggest for a school: its code in lower case, made valid. */
export function suggestLabel(code: string): string {
  let l = code
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, "")
    .replace(/^-+|-+$/g, "");
  if (l.length < 3) l = `${l}school`;
  if (labelProblem(l) === "reserved") l = `${l}-school`;
  return l.slice(0, 63);
}

const IPV4_RE = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/;
export const isIpv4 = (h: string) => IPV4_RE.test(h) && h.split(".").every((p) => Number(p) <= 255);

/**
 * The Host header made safe to look up: lower case, no port, no trailing dot, every label valid.
 * Returns null for anything malformed. IPv6 literals are refused (brackets are not allowed).
 */
export function normaliseHost(raw: string | null | undefined): string | null {
  if (!raw || raw.length > 255) return null;
  if (/[\s,@/\\[\]]/.test(raw)) return null;
  const parts = raw.split(":");
  if (parts.length > 2) return null;
  const [name, port] = parts as [string, string | undefined];
  if (port !== undefined && (!/^\d{1,5}$/.test(port) || Number(port) < 1 || Number(port) > 65535))
    return null;
  let n = name.toLowerCase();
  if (n.endsWith(".")) n = n.slice(0, -1);
  if (!n || n.length > 253) return null;
  if (!n.split(".").every((l) => DNS_LABEL_RE.test(l))) return null;
  return n;
}

/** Approved sign-in colours. Each has a contrast of at least 4.5:1 with white text. */
export const BRAND_COLORS = {
  green: "#15803D",
  blue: "#1D4ED8",
  navy: "#102A43",
  maroon: "#7F1D1D",
  purple: "#6B21A8",
  teal: "#0F766E",
  brown: "#78350F",
  charcoal: "#334155",
} as const;
export type BrandColor = keyof typeof BRAND_COLORS;
export const BRAND_COLOR_KEYS = Object.keys(BRAND_COLORS) as BrandColor[];

export const LOGIN_TEMPLATES = ["classic", "split", "banner"] as const;
export type LoginTemplate = (typeof LOGIN_TEMPLATES)[number];

/** What a school shows on its sign-in page; also the defaults when it chose nothing. */
export interface LoginBranding {
  template: LoginTemplate;
  color: BrandColor;
  welcomeTitle: string | null;
  welcomeMessage: string | null;
  showMotto: boolean;
}
export const DEFAULT_BRANDING: LoginBranding = {
  template: "classic",
  color: "green",
  welcomeTitle: null,
  welcomeMessage: null,
  showMotto: true,
};

const plainText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    // Plain words only: no angle brackets and no control characters (tab and new line are fine).
    .refine(
      (v) =>
        !/[<>]/.test(v) &&
        ![...v].some((c) => (c < " " && c !== "\t" && c !== "\n" && c !== "\r") || c === "\u007f"),
      {
        message: "Use plain words only",
      },
    )
    .transform((s) => (s === "" ? null : s.replace(/\s+/g, " ")))
    .nullable();

export const brandingUpdateSchema = z
  .object({
    template: z.enum(LOGIN_TEMPLATES),
    color: z.enum(BRAND_COLOR_KEYS as [BrandColor, ...BrandColor[]]),
    welcomeTitle: plainText(60),
    welcomeMessage: plainText(300),
    showMotto: z.boolean(),
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

/** Logo upload: base64 PNG or JPEG, at most 300 KB of file (about 400 KB of base64). */
export const LOGO_MAX_BYTES = 300 * 1024;
export const LOGO_MAX_PIXELS = 1024;
export const logoUploadSchema = z
  .object({
    data: z
      .string()
      .max(Math.ceil((LOGO_MAX_BYTES * 4) / 3) + 8)
      .regex(/^[A-Za-z0-9+/]+={0,2}$/),
    reason: z.string().trim().min(5).max(300),
  })
  .strict();

export const subdomainLabel = z
  .string()
  .trim()
  .toLowerCase()
  .refine((l) => labelProblem(l) === null, {
    message: "3 to 63 small letters, numbers or dashes; not a reserved word",
  });

export const subdomainChangeSchema = z
  .object({ label: subdomainLabel, reason: z.string().trim().min(10).max(300) })
  .strict();
export const domainToggleSchema = z.object({ reason: z.string().trim().min(10).max(300) }).strict();
