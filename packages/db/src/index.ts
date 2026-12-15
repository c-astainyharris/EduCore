// Database access for EduCore (spec v4.2, 4.4; D19).
// Every school-scoped operation runs inside ONE interactive transaction that first sets
// app.user_id, then app.school_id, with set_config(..., true) so the values are
// transaction-local and never leak between requests through the pool.
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient, Prisma } from "./generated/prisma/client.js";

export { Prisma, PrismaClient };
export * from "./generated/prisma/enums.js";

export type Db = PrismaClient;
export type Tx = Prisma.TransactionClient;

export interface DbOptions {
  /** Max pooled connections for this process. */
  max?: number;
}

export function createPrisma(connectionString: string, opts: DbOptions = {}): PrismaClient {
  const adapter = new PrismaPg({ connectionString, max: opts.max ?? 10 });
  return new PrismaClient({ adapter });
}

let root: PrismaClient | undefined;

/**
 * The process-wide client. Only the database layer, auth and platform code may use it
 * directly, for global tables (users, sessions, schools, plans). Modules must use the
 * request transaction; an ESLint rule enforces this (4.2).
 */
export function getRootPrisma(): PrismaClient {
  if (!root) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    root = createPrisma(url, { max: Number(process.env.DATABASE_POOL_MAX ?? 10) });
  }
  return root;
}

export function setRootPrisma(client: PrismaClient): void {
  root = client;
}

export interface TenantContext {
  userId: string | null;
  schoolId: string | null;
}

export const TX_TIMEOUT_MS = 10_000;

/** Sets the transaction-local tenant context (pipeline steps 2 and 4). */
export async function setContext(tx: Tx, ctx: Partial<TenantContext>): Promise<void> {
  if (ctx.userId !== undefined) {
    await tx.$executeRaw`SELECT set_config('app.user_id', ${ctx.userId ?? ""}, true)`;
  }
  if (ctx.schoolId !== undefined) {
    await tx.$executeRaw`SELECT set_config('app.school_id', ${ctx.schoolId ?? ""}, true)`;
  }
}

/** Runs `fn` in one transaction with the tenant context set first. */
export async function withTenant<T>(
  db: PrismaClient,
  ctx: TenantContext,
  fn: (tx: Tx) => Promise<T>,
  opts: { timeoutMs?: number; isolationLevel?: Prisma.TransactionIsolationLevel } = {},
): Promise<T> {
  return db.$transaction(
    async (tx) => {
      await setContext(tx, { userId: ctx.userId, schoolId: ctx.schoolId });
      return fn(tx);
    },
    { timeout: opts.timeoutMs ?? TX_TIMEOUT_MS, maxWait: 5_000, isolationLevel: opts.isolationLevel },
  );
}

/** Domain error codes raised by triggers and constraints (14.3), translated for the API (18.3). */
const RAISED_CODES = [
  "IMMUTABLE_RECORD",
  "INVALID_STATE",
  "CURRENCY_MISMATCH",
  "PERIOD_LOCKED",
  "ROLE_ESCALATION",
  "SELF_APPROVAL",
  "FORBIDDEN",
] as const;

export type DbErrorCode =
  (typeof RAISED_CODES)[number] | "UNIQUE_VIOLATION" | "FK_VIOLATION" | "CHECK_VIOLATION" | "RLS_VIOLATION";

export function classifyDbError(
  e: unknown,
): { code: DbErrorCode; constraint?: string; text?: string } | null {
  const err = e as { code?: string; message?: string; meta?: Record<string, unknown>; cause?: unknown };
  const text = `${err?.message ?? ""} ${JSON.stringify(err?.meta ?? {})} ${String((err?.cause as { message?: string })?.message ?? "")}`;
  for (const code of RAISED_CODES) if (text.includes(code)) return { code };
  if (err?.code === "P2002" || /23505|unique constraint/i.test(text)) {
    // Prisma 7 driver adapters report the index name in meta.driverAdapterError.cause.constraint.
    const cause = (
      err?.meta as
        | { driverAdapterError?: { cause?: { constraint?: { index?: string; fields?: string[] } } } }
        | undefined
    )?.driverAdapterError?.cause;
    const m = /unique constraint "([\w]+)"/i.exec(text) ?? /on the constraint: `([\w]+)`/i.exec(text);
    return { code: "UNIQUE_VIOLATION", constraint: cause?.constraint?.index ?? m?.[1], text };
  }
  if (err?.code === "P2003" || /23503|foreign key/i.test(text)) return { code: "FK_VIOLATION" };
  if (/row-level security/i.test(text)) return { code: "RLS_VIOLATION" };
  if (/23514|check constraint/i.test(text)) return { code: "CHECK_VIOLATION" };
  return null;
}
