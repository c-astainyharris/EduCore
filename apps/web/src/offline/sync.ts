// Sync engine for offline rolls (spec 16.3). Sends the outbox oldest first, one at a time.
// applied/duplicate → removed · VERSION_CONFLICT → conflict list · 401 → wait for sign-in ·
// FEATURE_OFF / other 4xx → failed list (never retried) · 5xx / network → retry with backoff.
import { uuidv7 } from "@educore/shared";
import { ApiError, api } from "@/services/api";
import { deleteOutbox, outbox, putOutbox, type OutboxItem } from "./db";

const BACKOFF_MS = [5_000, 30_000, 120_000, 300_000];

export type SyncStatus = {
  pending: number;
  conflicts: number;
  failed: number;
  needsSignIn: boolean;
  syncing: boolean;
};

type Sender = (item: OutboxItem) => Promise<{ result: string; version: number }>;

const defaultSender: Sender = (item) =>
  api.post(
    "/attendance/rolls",
    {
      sectionId: item.sectionId,
      date: item.date,
      baseVersion: item.baseVersion,
      capturedAt: item.capturedAt,
      ...(item.changeReason ? { changeReason: item.changeReason } : {}),
      records: item.records,
    },
    { idempotencyKey: item.operationId },
  );

const listeners = new Set<(s: SyncStatus) => void>();
let status: SyncStatus = { pending: 0, conflicts: 0, failed: 0, needsSignIn: false, syncing: false };

export function onSyncStatus(fn: (s: SyncStatus) => void): () => void {
  listeners.add(fn);
  fn(status);
  return () => listeners.delete(fn);
}

async function publish(userId: string, patch: Partial<SyncStatus> = {}) {
  const items = await outbox(userId);
  status = {
    ...status,
    ...patch,
    pending: items.filter((i) => i.state === "pending").length,
    conflicts: items.filter((i) => i.state === "conflict").length,
    failed: items.filter((i) => i.state === "failed").length,
  };
  listeners.forEach((l) => l(status));
}

/** Save a roll on this phone; it is sent when the device is online. */
export async function queueRoll(
  input: Omit<OutboxItem, "operationId" | "state" | "attempts" | "nextAttemptAt">,
): Promise<OutboxItem> {
  const item: OutboxItem = {
    ...input,
    operationId: uuidv7(),
    state: "pending",
    attempts: 0,
    nextAttemptAt: 0,
  };
  await putOutbox(item);
  await publish(input.userId);
  return item;
}

let running = false;

export async function syncOnce(
  userId: string,
  send: Sender = defaultSender,
  now = Date.now(),
): Promise<SyncStatus> {
  if (running) return status;
  running = true;
  await publish(userId, { syncing: true });
  try {
    for (const item of await outbox(userId)) {
      if (item.state !== "pending" || item.nextAttemptAt > now) continue;
      try {
        await send(item);
        await deleteOutbox(item.operationId);
      } catch (e) {
        if (e instanceof ApiError && e.code === "VERSION_CONFLICT") {
          await putOutbox({
            ...item,
            state: "conflict",
            server: (e.details?.server as OutboxItem["server"]) ?? undefined,
          });
        } else if (e instanceof ApiError && (e.status === 401 || e.code === "MFA_REQUIRED")) {
          await publish(userId, { needsSignIn: true });
          break; // keep the outbox; ask the same user to sign in, then resume
        } else if (e instanceof ApiError && e.status >= 400 && e.status < 500 && e.status !== 429) {
          await putOutbox({ ...item, state: "failed", error: e.message });
        } else {
          const attempts = item.attempts + 1;
          await putOutbox({
            ...item,
            attempts,
            nextAttemptAt: now + BACKOFF_MS[Math.min(attempts - 1, BACKOFF_MS.length - 1)]!,
          });
          break; // network or server problem: stop and try again later
        }
      }
    }
  } finally {
    running = false;
    await publish(userId, { syncing: false });
  }
  return status;
}

/** "Keep mine": send again on top of the server's version, with a new operation ID. */
export async function keepMine(item: OutboxItem) {
  await putOutbox({
    ...item,
    operationId: uuidv7(),
    state: "pending",
    baseVersion: item.server?.version ?? item.baseVersion,
    attempts: 0,
    nextAttemptAt: 0,
    server: undefined,
  });
  await deleteOutbox(item.operationId);
  await publish(item.userId);
}

/** "Keep the saved one": drop the phone's version. */
export async function keepSaved(item: OutboxItem) {
  await deleteOutbox(item.operationId);
  await publish(item.userId);
}

/** Triggers: app open, back online, every 60 s while online with items, and "Send now". */
export function startSync(userId: string): () => void {
  const run = () => {
    if (navigator.onLine) void syncOnce(userId);
  };
  run();
  window.addEventListener("online", run);
  const timer = window.setInterval(run, 60_000);
  return () => {
    window.removeEventListener("online", run);
    window.clearInterval(timer);
  };
}

export const markSignedIn = () => {
  status = { ...status, needsSignIn: false };
  listeners.forEach((l) => l(status));
};
