// Prints the API route catalogue as Markdown (used for docs/api-design.md, appendix A).
// Usage: pnpm docs:routes > docs/api-routes.md
import { ROUTES } from "../apps/api/src/modules/index.ts";

const perm = (p: unknown) =>
  typeof p === "string" ? p : `any of: ${(p as { anyOf: string[] }).anyOf.join(", ")}`;
const built = ROUTES.filter((r) => r.implemented !== false).length;
console.log(
  `# API route catalogue\n\nGenerated from the route registry by \`pnpm docs:routes\`. ${built} routes are built; ${ROUTES.length - built} are planned and answer **501 NOT_IMPLEMENTED** after every access check.\n`,
);
console.log("| Method | Path (/api/v1) | Feature | Permission | Built | What it does |");
console.log("|---|---|---|---|---|---|");
for (const r of ROUTES)
  console.log(
    `| ${r.method.toUpperCase()} | \`${r.path}\` | ${r.feature} | ${perm(r.permission)} | ${r.implemented === false ? "planned" : "yes"} | ${r.summary.replace(/\|/g, "/")} |`,
  );
