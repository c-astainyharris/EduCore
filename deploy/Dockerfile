# EduCore images (spec 21.3; D68). Build from the repository root:
#   docker build -f deploy/Dockerfile --target app -t educore-app:<sha> .
#   docker build -f deploy/Dockerfile --target web -t educore-web:<sha> .
# "app" is one image for the API, the worker, migrations and backups (different commands);
# "web" is Caddy with the built web app and deploy/Caddyfile.

FROM node:22.12-bookworm-slim AS build
WORKDIR /app
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
# Download every package from the lockfile first, so code changes reuse this layer.
COPY pnpm-lock.yaml pnpm-workspace.yaml ./
RUN pnpm fetch --frozen-lockfile
COPY . .
RUN pnpm install --offline --frozen-lockfile \
 && pnpm db:generate \
 && pnpm build

FROM node:22.12-bookworm-slim AS app
WORKDIR /app
# PostgreSQL 16 client tools (pg_dump, pg_restore) from the PostgreSQL project for backups;
# Debian 12 only ships version 15, which cannot dump a 16 server.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ca-certificates curl gnupg \
 && install -d /usr/share/postgresql-common/pgdg \
 && curl -fsSL https://www.postgresql.org/media/keys/ACCC4CF8.asc -o /usr/share/postgresql-common/pgdg/apt.postgresql.org.asc \
 && echo "deb [signed-by=/usr/share/postgresql-common/pgdg/apt.postgresql.org.asc] https://apt.postgresql.org/pub/repos/apt bookworm-pgdg main" > /etc/apt/sources.list.d/pgdg.list \
 && apt-get update \
 && apt-get install -y --no-install-recommends postgresql-client-16 \
 && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.28.0 --activate
COPY --from=build /app /app
# Chromium for receipt and report card PDFs (the worker), with the system libraries it needs.
RUN pnpm --filter @educore/pdf exec playwright install --with-deps chromium \
 && mv /root/.cache/ms-playwright /ms-playwright && chmod -R a+rX /ms-playwright
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright \
    NODE_ENV=production \
    EDUCORE_IGNORE_DOTENV=1
USER node
EXPOSE 4000
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:4000/api/v1/healthz').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
# API by default. Worker: node apps/worker/dist/index.js   Migrations: pnpm db:migrate
# Backup: pnpm ops:backup   (the health check only applies to the API)
CMD ["node", "apps/api/dist/index.js"]

FROM caddy:2.10 AS web
COPY deploy/Caddyfile /etc/caddy/Caddyfile
COPY --from=build /app/apps/web/dist /srv/web
