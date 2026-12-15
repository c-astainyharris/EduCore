// Attendance rules (spec 10; D33, D35). Times are UTC; Liberia is UTC+0 with no daylight saving.

export const OFFLINE_WINDOW_DAYS = 7;

const dayNumber = (isoDate: string) => Math.floor(Date.parse(`${isoDate}T00:00:00Z`) / 86_400_000);

/** ATT-02 / D35: a roll may be captured for today or up to 7 days back, never the future. */
export function withinCaptureWindow(
  rollDate: string,
  today: string,
  windowDays = OFFLINE_WINDOW_DAYS,
): boolean {
  const diff = dayNumber(today) - dayNumber(rollDate);
  return diff >= 0 && diff <= windowDays;
}

/** ATT-06: not in the future, not a day off, inside the academic year. */
export function isSchoolDay(
  rollDate: string,
  year: { startsOn: string; endsOn: string },
  daysOff: ReadonlySet<string>,
): boolean {
  if (rollDate < year.startsOn || rollDate > year.endsOn) return false;
  const weekday = new Date(`${rollDate}T00:00:00Z`).getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  return !daysOff.has(rollDate);
}

/** ATT-07 / D33: absence SMS only if the roll is first applied before the cut-off on the roll's own date. */
export function absenceSmsAllowed(rollDate: string, appliedAtIso: string, cutoff = "16:00"): boolean {
  const applied = new Date(appliedAtIso);
  const appliedDate = applied.toISOString().slice(0, 10);
  if (appliedDate !== rollDate) return false;
  const [h, m] = cutoff.split(":").map(Number) as [number, number];
  return applied.getUTCHours() * 60 + applied.getUTCMinutes() < h * 60 + m;
}

/** ATT-05: changes to rolls older than 7 days need attendance.amend.old. */
export function needsOldAmendPermission(rollDate: string, today: string): boolean {
  return dayNumber(today) - dayNumber(rollDate) > OFFLINE_WINDOW_DAYS;
}

export function countStatuses(
  statuses: readonly string[],
): Record<"present" | "absent" | "late" | "excused", number> {
  const out = { present: 0, absent: 0, late: 0, excused: 0 };
  for (const s of statuses) if (s in out) out[s as keyof typeof out]++;
  return out;
}
