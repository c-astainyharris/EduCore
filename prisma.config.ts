// Prisma 7 configuration. The CLI connects as the migration role (educore_owner).
import "./scripts/lib/load-dotenv.ts";
import { defineConfig } from "prisma/config";

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx --conditions=development prisma/seed/index.ts",
  },
  datasource: {
    url: process.env.MIGRATION_DATABASE_URL ?? "postgresql://educore_owner:change_me@localhost:5433/educore",
  },
});
