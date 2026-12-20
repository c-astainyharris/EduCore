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
  // SMS delivery reports (D66). The API's public address, as providers call it.
  PUBLIC_API_URL: z.string().url().optional(),
  // Secret part of the Orange delivery-report address: /api/v1/webhooks/sms/orange/<token>.
  SMS_WEBHOOK_TOKEN: z.string().min(24, "SMS_WEBHOOK_TOKEN must be at least 24 characters").optional(),
  // Used only to check Twilio's signature on delivery reports.
  TWILIO_AUTH_TOKEN: z.string().optional(),
  // Files (D67): "s3" for a private S3-compatible bucket, "local" for a folder (development only).
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  STORAGE_DIR: z.string().default(".storage"),
  STORAGE_LINK_SECRET: z.string().min(32, "STORAGE_LINK_SECRET must be at least 32 characters").optional(),
  STORAGE_ENDPOINT: z.string().optional(),
  STORAGE_BUCKET: z.string().optional(),
  STORAGE_ACCESS_KEY: z.string().optional(),
  STORAGE_SECRET_KEY: z.string().optional(),
  STORAGE_REGION: z.string().optional(),
  STORAGE_PATH_STYLE: z.enum(["true", "false"]).default("false"),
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
