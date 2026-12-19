// Where file bytes live (spec 15, NFR storage; D67).
// - s3: a private S3-compatible bucket (AWS S3, Cloudflare R2, Wasabi, MinIO). Downloads are
//   5-minute signed links straight to the bucket, made only after EduCore checked permission.
// - local: a folder on the API machine, for development and tests. Links point at the API's
//   /api/v1/files/local/<token> address; the token is signed and expires the same way.
// Keys never contain names, phone numbers or other personal details.
import { createHmac, timingSafeEqual } from "node:crypto";
import { mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import {
  DeleteObjectCommand,
  GetObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

/** Signed links last 5 minutes (spec 15). */
export const LINK_SECONDS = 300;

export interface LinkOptions {
  filename: string;
  mime: string;
  seconds?: number;
}

export interface FileStore {
  readonly name: "s3" | "local";
  put(key: string, data: Buffer, mime: string): Promise<void>;
  get(key: string): Promise<Buffer>;
  /** A link that downloads the file for a short time. */
  link(key: string, opts: LinkOptions, now?: Date): Promise<string>;
  /** Keys under a prefix (used for backups and their retention). */
  list(prefix: string): Promise<string[]>;
  remove(key: string): Promise<void>;
}

const KEY = /^[a-z0-9][a-z0-9/_.-]{0,250}$/;
function checkKey(key: string): string {
  if (!KEY.test(key) || key.includes("..") || key.includes("//")) throw new Error("Bad storage key");
  return key;
}

const disposition = (filename: string) =>
  `attachment; filename="${filename.replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "")}"; filename*=UTF-8''${encodeURIComponent(filename)}`;

// ------------------------------------------------------------------ S3-compatible

export interface S3Config {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  /** Leave empty for AWS; set for R2, Wasabi or MinIO. */
  endpoint?: string;
  /** Path-style addresses (bucket in the path), needed by MinIO. */
  forcePathStyle?: boolean;
}

export class S3FileStore implements FileStore {
  readonly name = "s3" as const;
  private readonly client: S3Client;
  constructor(private readonly cfg: S3Config) {
    this.client = new S3Client({
      region: cfg.region,
      endpoint: cfg.endpoint || undefined,
      forcePathStyle: cfg.forcePathStyle,
      credentials: { accessKeyId: cfg.accessKeyId, secretAccessKey: cfg.secretAccessKey },
    });
  }
  async put(key: string, data: Buffer, mime: string) {
    await this.client.send(
      new PutObjectCommand({ Bucket: this.cfg.bucket, Key: checkKey(key), Body: data, ContentType: mime }),
    );
  }
  async get(key: string) {
    const r = await this.client.send(new GetObjectCommand({ Bucket: this.cfg.bucket, Key: checkKey(key) }));
    return Buffer.from(await r.Body!.transformToByteArray());
  }
  async list(prefix: string) {
    const keys: string[] = [];
    let token: string | undefined;
    do {
      const r = await this.client.send(
        new ListObjectsV2Command({ Bucket: this.cfg.bucket, Prefix: prefix, ContinuationToken: token }),
      );
      for (const o of r.Contents ?? []) if (o.Key) keys.push(o.Key);
      token = r.IsTruncated ? r.NextContinuationToken : undefined;
    } while (token);
    return keys;
  }
  async remove(key: string) {
    await this.client.send(new DeleteObjectCommand({ Bucket: this.cfg.bucket, Key: checkKey(key) }));
  }
  async link(key: string, opts: LinkOptions, now = new Date()) {
    return getSignedUrl(
      this.client,
      new GetObjectCommand({
        Bucket: this.cfg.bucket,
        Key: checkKey(key),
        ResponseContentType: opts.mime,
        ResponseContentDisposition: disposition(opts.filename),
      }),
      { expiresIn: opts.seconds ?? LINK_SECONDS, signingDate: now },
    );
  }
}

// ------------------------------------------------------------------ local folder

interface LocalToken {
  k: string; // key
  f: string; // filename
  m: string; // mime
  e: number; // expires, seconds since 1970
}

const b64 = (s: string) => Buffer.from(s).toString("base64url");
const sign = (secret: string, body: string) => createHmac("sha256", secret).update(body).digest("base64url");

export class LocalFileStore implements FileStore {
  readonly name = "local" as const;
  constructor(
    private readonly dir: string,
    private readonly secret: string,
    /** The API's own address as the browser sees it, for example http://localhost:5173 or "". */
    private readonly baseUrl = "",
  ) {
    if (secret.length < 32) throw new Error("STORAGE_LINK_SECRET must be at least 32 characters");
  }
  private file(key: string) {
    const full = path.resolve(this.dir, checkKey(key));
    if (!full.startsWith(path.resolve(this.dir) + path.sep)) throw new Error("Bad storage key");
    return full;
  }
  async put(key: string, data: Buffer) {
    const f = this.file(key);
    await mkdir(path.dirname(f), { recursive: true });
    await writeFile(f, data, { flag: "w" });
  }
  async get(key: string) {
    return readFile(this.file(key));
  }
  async list(prefix: string) {
    const root = path.resolve(this.dir);
    try {
      const entries = await readdir(root, { recursive: true, withFileTypes: true });
      return entries
        .filter((d) => d.isFile())
        .map((d) => path.relative(root, path.join(d.parentPath, d.name)).split(path.sep).join("/"))
        .filter((k) => k.startsWith(prefix))
        .sort();
    } catch {
      return []; // no folder yet
    }
  }
  async remove(key: string) {
    await rm(this.file(key), { force: true });
  }
  async link(key: string, opts: LinkOptions, now = new Date()) {
    const t: LocalToken = {
      k: checkKey(key),
      f: opts.filename,
      m: opts.mime,
      e: Math.floor(now.getTime() / 1000) + (opts.seconds ?? LINK_SECONDS),
    };
    const body = b64(JSON.stringify(t));
    return `${this.baseUrl.replace(/\/$/, "")}/api/v1/files/local/${body}.${sign(this.secret, body)}`;
  }
  /** Checks a link token; null when it is forged, broken or expired. */
  open(token: string, now = new Date()): { key: string; filename: string; mime: string } | null {
    const [body, sig] = token.split(".");
    if (!body || !sig) return null;
    const want = Buffer.from(sign(this.secret, body));
    const got = Buffer.from(sig);
    if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
    let t: LocalToken;
    try {
      t = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as LocalToken;
    } catch {
      return null;
    }
    if (typeof t.e !== "number" || t.e * 1000 < now.getTime()) return null;
    return { key: checkKey(t.k), filename: t.f, mime: t.m };
  }
  /** The Content-Disposition header for a download. */
  static disposition = disposition;
}

// ------------------------------------------------------------------ set-up from settings

export type StorageEnv = Partial<
  Record<
    | "NODE_ENV"
    | "SESSION_PEPPER"
    | "STORAGE_DRIVER"
    | "STORAGE_DIR"
    | "STORAGE_LINK_SECRET"
    | "STORAGE_ENDPOINT"
    | "STORAGE_BUCKET"
    | "STORAGE_ACCESS_KEY"
    | "STORAGE_SECRET_KEY"
    | "STORAGE_REGION"
    | "STORAGE_PATH_STYLE",
    string
  >
>;

export function createFileStore(env: StorageEnv): FileStore {
  const driver = env.STORAGE_DRIVER || "local";
  if (driver === "local") {
    if (env.NODE_ENV === "production")
      throw new Error("STORAGE_DRIVER local keeps files on one machine; use s3 in production.");
    // Development: without its own secret, the link secret is derived from SESSION_PEPPER, so an
    // existing .env keeps working. The API and the worker derive the same one.
    const secret =
      env.STORAGE_LINK_SECRET ||
      (env.SESSION_PEPPER
        ? createHmac("sha256", env.SESSION_PEPPER).update("educore-storage-links").digest("hex")
        : "");
    if (!secret) throw new Error("STORAGE_LINK_SECRET is needed for STORAGE_DRIVER local.");
    return new LocalFileStore(env.STORAGE_DIR || ".storage", secret);
  }
  if (driver === "s3") {
    const need = (k: keyof StorageEnv) => {
      const v = env[k];
      if (!v) throw new Error(`${k} is needed for STORAGE_DRIVER s3.`);
      return v;
    };
    return new S3FileStore({
      bucket: need("STORAGE_BUCKET"),
      region: env.STORAGE_REGION || "auto",
      accessKeyId: need("STORAGE_ACCESS_KEY"),
      secretAccessKey: need("STORAGE_SECRET_KEY"),
      endpoint: env.STORAGE_ENDPOINT || undefined,
      forcePathStyle: env.STORAGE_PATH_STYLE === "true",
    });
  }
  throw new Error(`STORAGE_DRIVER "${driver}" is not known. Use local or s3.`);
}
