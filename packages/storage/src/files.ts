// Keeping a file: check its real type and size, store the bytes, record it in `files` (D67).
import { createHash } from "node:crypto";
import type { Tx } from "@educore/db";
import { uuidv7 } from "@educore/shared";
import type { FileStore } from "./stores.js";
import { detectType, MAX_BYTES, MIME, type FileType } from "./types.js";

/** What the file is for; part of its storage key, so keys never carry personal details. */
export type FileKind =
  | "receipt"
  | "report_card"
  | "import"
  | "import_errors"
  | "logo"
  | "student_document"
  | "data_export";

/**
 * generated: made by EduCore itself (receipts, report cards, error lists).
 * not_scanned: uploaded by a person; no malware scanner is set up yet, so it is only ever
 * offered back as a download to staff allowed to see it, never shown in the browser.
 * image_checked: a school logo (D72): PNG or JPEG by its bytes, size and pixel limits checked.
 * Shown only as an image on the school's sign-in page, with nosniff.
 */
export type ScanStatus = "generated" | "not_scanned" | "image_checked";

export class FileRefused extends Error {
  constructor(readonly reason: "type" | "size") {
    super(reason === "type" ? "File type not allowed" : "File too large");
  }
}

export interface SavedFile {
  id: string;
  key: string;
  type: FileType;
  mime: string;
  size: number;
  sha256: string;
}

export async function saveFile(
  tx: Tx,
  store: FileStore,
  f: {
    schoolId: string;
    data: Buffer;
    kind: FileKind;
    allow: FileType[];
    scan: ScanStatus;
    createdBy: string | null;
    now: Date;
  },
): Promise<SavedFile> {
  const type = detectType(f.data);
  if (!type || !f.allow.includes(type)) throw new FileRefused("type");
  if (f.data.length > MAX_BYTES[type]) throw new FileRefused("size");
  const id = uuidv7();
  const key = `schools/${f.schoolId}/${f.kind}/${f.now.getUTCFullYear()}/${id}.${type}`;
  const sha256 = createHash("sha256").update(f.data).digest("hex");
  // Bytes first: if the transaction then fails, an unused object is left, never a row with no file.
  await store.put(key, f.data, MIME[type]);
  await tx.files.create({
    data: {
      id,
      school_id: f.schoolId,
      storage_key: key,
      mime: MIME[type],
      size: f.data.length,
      sha256,
      scan_status: f.scan,
      created_by: f.createdBy,
    },
  });
  return { id, key, type, mime: MIME[type], size: f.data.length, sha256 };
}
