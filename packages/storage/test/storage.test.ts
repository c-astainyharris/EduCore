// File types, the local folder store and the S3 store. The S3 store talks to a small stand-in
// server here (no real bucket), which checks the requests are signed S3 requests.
import { createServer, type Server } from "node:http";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createFileStore, detectType, LocalFileStore, S3FileStore, safeFilename } from "../src/index.js";

const PDF = Buffer.from("%PDF-1.7\n1 0 obj<<>>endobj\ntrailer<<>>\n%%EOF");
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13]);
const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 16, 0x4a, 0x46, 0x49, 0x46]);
const zip = (...names: string[]) =>
  Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(names.join("\0"))]);
const SECRET = "local-link-secret-for-tests-0123456789";

describe("file types are read from the bytes", () => {
  it("knows PDF, PNG, JPEG, XLSX and ZIP", () => {
    expect(detectType(PDF)).toBe("pdf");
    expect(detectType(PNG)).toBe("png");
    expect(detectType(JPEG)).toBe("jpeg");
    expect(detectType(zip("[Content_Types].xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"))).toBe(
      "xlsx",
    );
    expect(detectType(zip("students.csv", "users.csv"))).toBe("zip");
  });
  it("refuses anything else, whatever its name says", () => {
    // A .docx is a zip too: it reads as "zip", and no upload allows that type — only the
    // worker's own generated export does (EXP-01).
    expect(detectType(zip("[Content_Types].xml", "word/document.xml"))).toBe("zip");
    expect(detectType(Buffer.from("<html><script>alert(1)</script>"))).toBeNull();
    expect(detectType(Buffer.from("MZ\x90\x00\x03\x00\x00\x00"))).toBeNull(); // a Windows program
    expect(detectType(Buffer.from("%PD"))).toBeNull();
  });
  it("makes safe download names", () => {
    expect(safeFilename("Receipt RCP-000012.pdf", "pdf")).toBe("Receipt RCP-000012.pdf");
    expect(safeFilename('../../etc/"passwd"<x>', "pdf")).toBe("....etcpasswdx.pdf");
    expect(safeFilename("", "jpeg")).toBe("file.jpg");
  });
});

describe("local folder store", () => {
  let dir = "";
  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "educore-files-"));
  });
  afterAll(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  it("keeps bytes and gives a signed link that expires after 5 minutes", async () => {
    const s = new LocalFileStore(dir, SECRET);
    await s.put("schools/a/receipt/2026/x.pdf", PDF);
    expect(await s.get("schools/a/receipt/2026/x.pdf")).toEqual(PDF);
    const now = new Date("2026-12-14T08:00:00Z");
    const link = await s.link(
      "schools/a/receipt/2026/x.pdf",
      { filename: "Receipt.pdf", mime: "application/pdf" },
      now,
    );
    expect(link).toMatch(/^\/api\/v1\/files\/local\/[\w-]+\.[\w-]+$/);
    const token = link.split("/").pop()!;
    expect(s.open(token, new Date("2026-12-14T08:04:59Z"))).toEqual({
      key: "schools/a/receipt/2026/x.pdf",
      filename: "Receipt.pdf",
      mime: "application/pdf",
    });
    expect(s.open(token, new Date("2026-12-14T08:05:01Z"))).toBeNull();
  });

  it("refuses changed or forged links and keys that leave the folder", async () => {
    const s = new LocalFileStore(dir, SECRET);
    const link = await s.link("schools/a/x.pdf", { filename: "a.pdf", mime: "application/pdf" });
    const [body, sig] = link.split("/").pop()!.split(".");
    const other = Buffer.from(
      JSON.stringify({ k: "schools/b/x.pdf", f: "a.pdf", m: "application/pdf", e: 9e9 }),
    ).toString("base64url");
    expect(s.open(`${other}.${sig}`)).toBeNull();
    expect(new LocalFileStore(dir, SECRET.replace("0", "9")).open(`${body}.${sig}`)).toBeNull();
    await expect(s.put("../outside.pdf", PDF)).rejects.toThrow("Bad storage key");
    await expect(s.get("schools/../../etc/passwd")).rejects.toThrow("Bad storage key");
  });

  it("is refused in production, and needs a long secret", () => {
    expect(() => createFileStore({ NODE_ENV: "production", STORAGE_LINK_SECRET: SECRET })).toThrow(
      "use s3 in production",
    );
    expect(() => new LocalFileStore(dir, "short")).toThrow("at least 32");
    expect(() => createFileStore({ STORAGE_DRIVER: "s3" })).toThrow("STORAGE_BUCKET is needed");
    expect(() => createFileStore({})).toThrow("STORAGE_LINK_SECRET is needed");
    // An existing development .env (no link secret) still works.
    expect(
      createFileStore({ SESSION_PEPPER: "dev-only-session-pepper-change-me-0123456789abcdef" }).name,
    ).toBe("local");
  });
});

describe("S3 store", () => {
  let server: Server;
  let base = "";
  const objects = new Map<string, { body: Buffer; type: string }>();
  const seen: { method: string; url: string; auth: string }[] = [];

  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        seen.push({ method: req.method!, url: req.url!, auth: String(req.headers.authorization ?? "") });
        const key = decodeURIComponent(new URL(req.url!, "http://x").pathname);
        if (req.method === "PUT") {
          objects.set(key, { body: Buffer.concat(chunks), type: String(req.headers["content-type"]) });
          res.writeHead(200, { ETag: '"1"' }).end();
        } else if (req.method === "GET" && objects.has(key)) {
          res.writeHead(200, { "Content-Type": objects.get(key)!.type }).end(objects.get(key)!.body);
        } else res.writeHead(404).end();
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const a = server.address() as { port: number };
    base = `http://127.0.0.1:${a.port}`;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  const store = () =>
    new S3FileStore({
      bucket: "educore-test",
      region: "auto",
      accessKeyId: "AKTEST",
      secretAccessKey: "secret",
      endpoint: base,
      forcePathStyle: true,
    });

  it("puts and gets objects with signed S3 requests", async () => {
    await store().put("schools/a/receipt/2026/x.pdf", PDF, "application/pdf");
    expect(objects.get("/educore-test/schools/a/receipt/2026/x.pdf")).toEqual({
      body: PDF,
      type: "application/pdf",
    });
    expect(seen[0]!.auth).toMatch(/^AWS4-HMAC-SHA256 Credential=AKTEST\/\d{8}\/auto\/s3\/aws4_request/);
    expect(await store().get("schools/a/receipt/2026/x.pdf")).toEqual(PDF);
  });

  it("makes 5-minute download links that name the file", async () => {
    const link = new URL(
      await store().link("schools/a/receipt/2026/x.pdf", {
        filename: "Receipt RCP-000012.pdf",
        mime: "application/pdf",
      }),
    );
    expect(link.pathname).toBe("/educore-test/schools/a/receipt/2026/x.pdf");
    expect(link.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(link.searchParams.get("X-Amz-Signature")).toMatch(/^[0-9a-f]{64}$/);
    expect(link.searchParams.get("response-content-disposition")).toBe(
      `attachment; filename="Receipt RCP-000012.pdf"; filename*=UTF-8''Receipt%20RCP-000012.pdf`,
    );
    // The link works against the server without any other credentials.
    const res = await fetch(link);
    expect(Buffer.from(await res.arrayBuffer())).toEqual(PDF);
  });
});
