// IndexedDB store for offline attendance (spec 16.3). Everything is keyed by user, and a
// different user on the same phone never sees another user's rosters or outbox.
import { openDB, type DBSchema, type IDBPDatabase } from "idb";
import type { AttendanceStatus } from "@educore/shared";

export interface RosterCache {
  key: string; // `${userId}:${sectionId}`
  userId: string;
  sectionId: string;
  label: string;
  roster: { id: string; name: string; admissionNumber: string }[];
  cachedAt: number;
}

export interface OutboxItem {
  operationId: string; // UUIDv7, sent as Idempotency-Key
  userId: string;
  sectionId: string;
  sectionLabel: string;
  date: string;
  baseVersion: number;
  capturedAt: string;
  /** ATT-05: why an earlier day's roll is changing. */
  changeReason?: string;
  records: { studentId: string; status: AttendanceStatus; reason: string | null }[];
  state: "pending" | "conflict" | "failed";
  attempts: number;
  nextAttemptAt: number;
  error?: string;
  server?: {
    version: number;
    records: { studentId: string; status: AttendanceStatus; reason: string | null }[];
  };
}

interface Schema extends DBSchema {
  rosters: { key: string; value: RosterCache; indexes: { byUser: string } };
  outbox: { key: string; value: OutboxItem; indexes: { byUser: string } };
}

let dbp: Promise<IDBPDatabase<Schema>> | null = null;

export function db(): Promise<IDBPDatabase<Schema>> {
  if (!dbp) {
    dbp = openDB<Schema>("educore-offline", 1, {
      upgrade(d) {
        d.createObjectStore("rosters", { keyPath: "key" }).createIndex("byUser", "userId");
        d.createObjectStore("outbox", { keyPath: "operationId" }).createIndex("byUser", "userId");
      },
    });
    // Ask the browser not to clear our data when space is low (16.3).
    void navigator.storage?.persist?.().catch(() => undefined);
  }
  return dbp;
}

/** Test hook: forget the open connection. */
export async function resetDbForTests() {
  if (dbp) (await dbp).close();
  dbp = null;
}

export async function saveRosters(
  userId: string,
  sections: { id: string; label: string; roster: RosterCache["roster"] }[],
) {
  const d = await db();
  const tx = d.transaction("rosters", "readwrite");
  for (const s of sections)
    await tx.store.put({
      key: `${userId}:${s.id}`,
      userId,
      sectionId: s.id,
      label: s.label,
      roster: s.roster,
      cachedAt: Date.now(),
    });
  await tx.done;
}

export async function getRosters(userId: string): Promise<RosterCache[]> {
  return (await db()).getAllFromIndex("rosters", "byUser", userId);
}

export async function outbox(userId: string): Promise<OutboxItem[]> {
  const items = await (await db()).getAllFromIndex("outbox", "byUser", userId);
  return items.sort((a, b) => a.capturedAt.localeCompare(b.capturedAt));
}

export async function putOutbox(item: OutboxItem) {
  await (await db()).put("outbox", item);
}

export async function deleteOutbox(operationId: string) {
  await (await db()).delete("outbox", operationId);
}

/** After sign-out: remove this user's cached rosters and outbox (16.3). */
export async function clearUser(userId: string) {
  const d = await db();
  for (const store of ["rosters", "outbox"] as const) {
    const tx = d.transaction(store, "readwrite");
    const keys = await tx.store.index("byUser").getAllKeys(userId);
    for (const k of keys) await tx.store.delete(k);
    await tx.done;
  }
}
