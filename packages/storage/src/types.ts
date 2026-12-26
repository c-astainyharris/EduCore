// File types EduCore keeps, read from the file's own bytes, never from its name (spec 15).

export type FileType = "pdf" | "jpeg" | "png" | "xlsx" | "zip";

export const MIME: Record<FileType, string> = {
  pdf: "application/pdf",
  jpeg: "image/jpeg",
  png: "image/png",
  xlsx: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  zip: "application/zip",
};

/** Largest file kept, per type. */
export const MAX_BYTES: Record<FileType, number> = {
  pdf: 20 * 1024 * 1024,
  jpeg: 5 * 1024 * 1024,
  png: 5 * 1024 * 1024,
  xlsx: 5 * 1024 * 1024,
  zip: 100 * 1024 * 1024,
};

const starts = (b: Buffer, sig: number[]) => sig.every((x, i) => b[i] === x);

/**
 * The file's real type, or null when it is none of the allowed four.
 * An .xlsx is a zip whose entry names include [Content_Types].xml and xl/ parts; a .docx or
 * any other zip is refused.
 */
export function detectType(b: Buffer): FileType | null {
  if (b.length < 8) return null;
  if (starts(b, [0x25, 0x50, 0x44, 0x46, 0x2d])) return "pdf"; // %PDF-
  if (starts(b, [0xff, 0xd8, 0xff])) return "jpeg";
  if (starts(b, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return "png";
  if (starts(b, [0x50, 0x4b, 0x03, 0x04]) || starts(b, [0x50, 0x4b, 0x05, 0x06])) {
    // A zip: an .xlsx carries xl/ parts; anything else is a plain zip (data exports, EXP-01).
    const names = b.toString("latin1");
    if (names.includes("[Content_Types].xml") && names.includes("xl/workbook.xml")) return "xlsx";
    return "zip";
  }
  return null;
}

/** A file name safe to offer in a download: letters, digits, spaces, . _ - only. */
export function safeFilename(name: string, type: FileType): string {
  const ext = type === "jpeg" ? "jpg" : type;
  const base = name
    .replace(/\.[A-Za-z0-9]{1,5}$/, "")
    .normalize("NFKD")
    .replace(/[^\p{L}\p{N} ._-]/gu, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 80);
  return `${base || "file"}.${ext}`;
}
