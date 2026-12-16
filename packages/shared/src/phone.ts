// Liberian phone numbers as people type them: "0770 123 456", "077-012-3456", "231770123456"
// or "+231770123456". Stored in E.164 form ("+231770123456").

/** Returns the E.164 form, or null when the text is not a phone number. */
export function normalisePhone(raw: string): string | null {
  const digits = raw.trim().replace(/[\s().-]/g, "");
  if (/^\+\d{8,15}$/.test(digits)) return digits;
  if (/^0\d{8,9}$/.test(digits)) return `+231${digits.slice(1)}`;
  if (/^231\d{8,9}$/.test(digits)) return `+${digits}`;
  return null;
}

/** "+231770123456" → "0770 123 456" for screens and slips. Other countries are left as they are. */
export function displayPhone(e164: string): string {
  const m = /^\+231(\d{2,3})(\d{3})(\d{3})$/.exec(e164);
  return m ? `0${m[1]} ${m[2]} ${m[3]}` : e164;
}
