// Express application (spec 4, 15, 18). One API process; all routes under /api/v1.
import express, { type NextFunction, type Request, type Response } from "express";
import cookieParser from "cookie-parser";
import { pinoHttp } from "pino-http";
import { uuidv7 } from "@educore/shared";
import { AppError, errorBody } from "./http/errors.js";
import { createHandler, sendError } from "./http/pipeline.js";
import { ROUTES } from "./modules/index.js";
import { smsWebhooks } from "./modules/messaging/webhooks.js";
import { localFileDownloads } from "./modules/files/links.js";
import { opsStatus } from "./modules/health/ops.js";
import type { Services } from "./services.js";

export function createApp(services: Services) {
  const app = express();
  app.disable("x-powered-by");
  app.set("trust proxy", 1);
  app.set("query parser", "simple");

  // Request ID (UUIDv7) returned in X-Request-Id and shown on the UI error screen (18.3).
  app.use((req, res, next) => {
    res.locals.requestId = uuidv7();
    res.setHeader("X-Request-Id", String(res.locals.requestId));
    next();
  });

  // Security headers (18.1). The web app is served by its own static host with the same CSP.
  app.use((_req, res, next) => {
    res.setHeader("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'");
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Referrer-Policy", "same-origin");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cache-Control", "no-store");
    if (services.env.COOKIE_SECURE === "true")
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    next();
  });

  // CORS: same-origin by default; listed origins only (21.2 ALLOWED_ORIGINS).
  const allowed = new Set(
    services.env.ALLOWED_ORIGINS.split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  );
  app.use((req, res, next) => {
    const origin = req.headers.origin;
    if (origin && allowed.has(origin)) {
      res.setHeader("Access-Control-Allow-Origin", origin);
      res.setHeader("Access-Control-Allow-Credentials", "true");
      res.setHeader("Access-Control-Allow-Headers", "Content-Type, X-CSRF-Token, Idempotency-Key, If-Match");
      res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE");
      res.setHeader("Vary", "Origin");
      if (req.method === "OPTIONS") return void res.status(204).end();
    }
    next();
  });

  if (services.env.NODE_ENV !== "test") {
    app.use(
      pinoHttp({
        logger: services.log,
        genReqId: (_req, res) => String(res.locals.requestId),
        // Logs contain IDs, never names, phone numbers, grades or amounts (18.2).
        serializers: {
          req: (r: { method: string; url: string }) => ({ method: r.method, url: r.url.split("?")[0] }),
          res: (r: { statusCode: number }) => ({ statusCode: r.statusCode }),
        },
      }),
    );
  }
  // Caddy asks here before getting an on-demand certificate (D72). Outside /api, so Caddy never
  // passes it through from the internet; it answers only yes (200) or no (404), with no details.
  app.get("/internal/tls/allowed", async (req, res) => {
    const domain = typeof req.query.domain === "string" ? req.query.domain : undefined;
    try {
      res.status((await services.sites.allowsCertificate(domain)) ? 200 : 404).end();
    } catch {
      res.status(503).end();
    }
  });
  // Operations check for the uptime monitor (D68).
  app.use("/api/v1/ops", opsStatus(services));
  // Signed 5-minute download links for the local file store (development only; D67).
  app.use("/api/v1/files/local", localFileDownloads(services));
  // Provider delivery reports: no session or cookie; each provider is checked its own way (D66).
  app.use("/api/v1/webhooks/sms", smsWebhooks(services));
  // A spreadsheet upload is sent as base64 JSON: up to 5 MB of file (STU-15) needs a larger body.
  app.post("/api/v1/imports", express.json({ limit: "7mb" }));
  // A student document is base64 JSON too: up to 5 MB of file (STU-05).
  app.post("/api/v1/students/:id/documents", express.json({ limit: "8mb" }));
  app.use(express.json({ limit: "1mb" }));
  app.use(cookieParser());

  const api = express.Router();
  for (const def of ROUTES) api[def.method](def.path, createHandler(def, services));
  app.use("/api/v1", api);

  app.use((_req: Request, res: Response) => {
    res.status(404).json(errorBody(new AppError("NOT_FOUND"), String(res.locals.requestId)));
  });
  // Body-parser errors and anything unexpected.
  app.use((err: unknown, req: Request, res: Response, _next: NextFunction) => {
    const e = err as { type?: string; status?: number };
    if (e?.type === "entity.too.large")
      return void res
        .status(413)
        .json(
          errorBody(
            new AppError(req.path.startsWith("/api/v1/imports") ? "IMPORT_TOO_LARGE" : "PAYLOAD_TOO_LARGE"),
            String(res.locals.requestId),
          ),
        );
    if (e?.type === "entity.parse.failed")
      return void res
        .status(400)
        .json(errorBody(new AppError("VALIDATION_FAILED"), String(res.locals.requestId)));
    sendError(err, res, String(res.locals.requestId), services);
  });
  return app;
}
