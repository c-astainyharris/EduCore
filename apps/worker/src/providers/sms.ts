// SMS provider adapter (spec 13.1). Two real providers are chosen under D27; until then the
// console provider records messages without sending them. Logs never contain phone numbers.
import type { Logger } from "pino";

export interface SmsProvider {
  readonly name: string;
  send(to: string, text: string, ref: string): Promise<{ providerId: string }>;
}

export class ConsoleSmsProvider implements SmsProvider {
  readonly name = "console";
  constructor(private readonly log: Logger) {}
  async send(_to: string, text: string, ref: string) {
    this.log.info({ ref, parts: smsParts(text) }, "SMS (console provider, not sent)");
    return { providerId: `console-${ref}` };
  }
}

export function createSmsProvider(name: string, log: Logger): SmsProvider {
  if (name === "console") return new ConsoleSmsProvider(log);
  throw new Error(
    `SMS provider "${name}" is not built yet. Use SMS_PROVIDER=console (decision D27 pending).`,
  );
}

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
