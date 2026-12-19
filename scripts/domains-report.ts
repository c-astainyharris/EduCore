// Lists schools with no working web address, with the reason and a suggested label (D72;
// docs/domain-management.md section 8.1). Read-only: it changes nothing.
// Usage: pnpm ops:domains-report        Exit code 1 when any school needs an address.
// Give those schools an address from the EduCore team Schools page (Change address).
import pg from "pg";
import { labelProblem, suggestLabel } from "@educore/shared";
import { need } from "./lib/env.ts";

interface Row {
  id: string;
  code: string;
  name: string;
  status: string;
  labels: string[] | null;
  states: string[] | null;
}

async function main() {
  // school_domains and schools hold no tenant data and have no row-level security.
  const c = new pg.Client({ connectionString: need("DATABASE_URL") });
  await c.connect();
  try {
    const { rows } = await c.query<Row>(`
      SELECT s.id, s.code, s.name, s.status,
        array_agg(d.label ORDER BY d.created_at) FILTER (WHERE d.id IS NOT NULL) AS labels,
        array_agg(d.status::text ORDER BY d.created_at) FILTER (WHERE d.id IS NOT NULL) AS states
      FROM schools s
      LEFT JOIN school_domains d ON d.school_id = s.id AND d.kind = 'subdomain'
      GROUP BY s.id
      HAVING NOT bool_or(coalesce(d.is_primary AND d.status = 'active', false))
      ORDER BY s.name`);
    const used = new Set(
      (
        await c.query<{ label: string }>("SELECT label FROM school_domains WHERE kind = 'subdomain'")
      ).rows.map((r) => r.label),
    );
    if (rows.length === 0) {
      console.log("Every school has a working address.");
      return;
    }
    console.log(`${rows.length} school(s) need an address:\n`);
    for (const r of rows) {
      const own = r.code.toLowerCase();
      const why =
        r.labels && r.labels.length
          ? `address ${r.labels.map((l, i) => `${l} (${r.states![i]})`).join(", ")} not working`
          : labelProblem(own) === "invalid"
            ? `code ${r.code} is not a valid address`
            : labelProblem(own) === "reserved"
              ? `code ${r.code} is a reserved word`
              : used.has(own)
                ? `address ${own} is taken by another school`
                : "no address yet";
      let suggestion = suggestLabel(r.code);
      for (let n = 2; (used.has(suggestion) || labelProblem(suggestion)) && n < 1000; n++)
        suggestion = `${suggestLabel(r.code).slice(0, 58)}${n}`;
      console.log(`- ${r.code}  ${r.name}${r.status === "active" ? "" : ` [${r.status}]`}`);
      console.log(`    Why: ${why}. Suggested address: ${suggestion}`);
    }
    process.exitCode = 1;
  } finally {
    await c.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(2);
});
