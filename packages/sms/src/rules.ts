// Sending rules shared by the worker and the API (spec 13.1).

/** GSM-7 parts: 160 characters for one part, 153 per part after that (COM-04: at most 3). */
export function smsParts(text: string): number {
  return text.length <= 160 ? 1 : Math.ceil(text.length / 153);
}

/** COM-06: no SMS between 20:00 and 07:00 Liberia time (UTC+0). Returns when sending may start. */
export function nextSendTime(now: Date): Date | null {
  const h = now.getUTCHours();
  if (h >= 7 && h < 20) return null;
  const next = new Date(now);
  if (h >= 20) next.setUTCDate(next.getUTCDate() + 1);
  next.setUTCHours(7, 0, 0, 0);
  return next;
}

/** COM-02: a message that could not be handed over is tried again after 1, 5 and 30 minutes. */
export const RETRY_MINUTES = [1, 5, 30] as const;

/** When to try again after `attempts` tries, or null when no tries are left. */
export function retryAt(attempts: number, now: Date): Date | null {
  const wait = RETRY_MINUTES[attempts - 1];
  return wait === undefined ? null : new Date(now.getTime() + wait * 60_000);
}
