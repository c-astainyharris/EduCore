// Error reporting sends scrubbed events only (spec 18.4; D70). A small stand-in server takes the
// place of Sentry, so the test sees exactly what would leave the server.
import { createServer, type Server } from "node:http";
import { gunzipSync } from "node:zlib";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { flushErrorReporting, initErrorReporting, reportError, scrubText } from "../src/index.js";

describe("scrubbing", () => {
  it("removes phone numbers, emails and long tokens", () => {
    expect(scrubText("SMS to +231770000011 failed")).toBe("SMS to [phone] failed");
    expect(scrubText("call 0886 501 001 or 0770-000-020")).toBe("call [phone] or [phone]");
    expect(scrubText("user mary.doe@example.org")).toBe("user [email]");
    expect(scrubText("sid=abcdefghijklmnopqrstuvwxyz0123456789")).toBe("sid=[token]");
    expect(scrubText("Grade 7A has 32 students, year 2026")).toBe("Grade 7A has 32 students, year 2026");
  });
});

describe("reporting", () => {
  let server: Server;
  let port = 0;
  const bodies: string[] = [];
  beforeAll(async () => {
    server = createServer((req, res) => {
      const chunks: Buffer[] = [];
      req.on("data", (c: Buffer) => chunks.push(c));
      req.on("end", () => {
        const raw = Buffer.concat(chunks);
        bodies.push((req.headers["content-encoding"] === "gzip" ? gunzipSync(raw) : raw).toString());
        res.writeHead(200).end("{}");
      });
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    port = (server.address() as { port: number }).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it("is off without a DSN", () => {
    expect(initErrorReporting({ service: "api", environment: "test" })).toBe(false);
  });

  it("sends the error with safe tags, and nothing personal", async () => {
    expect(
      initErrorReporting({
        dsn: `http://publickey@127.0.0.1:${port}/1`,
        service: "api",
        environment: "test",
      }),
    ).toBe(true);
    const e = new Error("Payment for +231770000011 (mary.doe@example.org) failed");
    reportError(e, { requestId: "req-123", route: "POST /payments" });
    await flushErrorReporting(5000);
    const sent = bodies.join("\n");
    expect(sent).toContain("Payment for [phone] ([email]) failed");
    expect(sent).toContain('"requestId":"req-123"');
    expect(sent).toContain('"service":"api"');
    expect(sent).not.toContain("231770000011");
    expect(sent).not.toContain("mary.doe");
  });
});
