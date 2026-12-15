// All configuration comes from environment variables, validated at startup (spec 21.2).
// The process refuses to start if any required value is missing or invalid.
import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().url(),
  DATABASE_POOL_MAX: z.coerce.number().int().min(1).max(100).default(10),
  SESSION_PEPPER: z.string().min(32, "SESSION_PEPPER must be at least 32 characters"),
  MFA_ENCRYPTION_KEY: z
    .string()
    .regex(/^[0-9a-f]{64}$/i, "MFA_ENCRYPTION_KEY must be 64 hex characters (32 bytes)"),
  COOKIE_SECURE: z.enum(["true", "false"]).default("true"),
  APP_URL: z.string().url().default("http://localhost:5173"),
  ALLOWED_ORIGINS: z.string().default(""),
  API_PORT: z.coerce.number().int().default(4000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  FEATURE_FLAGS: z.string().default(""),
  JOBS_ENABLED: z.enum(["true", "false"]).default("true"),
  ERROR_TRACKING_DSN: z.string().optional(),
});

export type Env = z.infer<typeof schema>;

export function loadEnv(source: NodeJS.ProcessEnv = process.env): Env {
  const parsed = schema.safeParse(source);
  if (!parsed.success) {
    const problems = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`).join("\n");
    throw new Error(`Configuration is not valid:\n${problems}\nCopy .env.example to .env and fill it in.`);
  }
  if (parsed.data.NODE_ENV === "production" && parsed.data.COOKIE_SECURE !== "true") {
    throw new Error("COOKIE_SECURE must be true in production.");
  }
  return parsed.data;
}
