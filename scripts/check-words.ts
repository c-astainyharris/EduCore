// Plain-English checks (spec 17.3, NFR-18). Fails the build when:
//  1. a word resource uses a "Do not show" word or a sentence is too long;
//  2. a screen (apps/web) has literal text in JSX instead of a word key;
//  3. any source file uses the retired words "Bursar" or "Marksheet".
// Run: pnpm check:words
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { checkWords, en } from "@educore/shared";

const root = fileURLToPath(new URL("..", import.meta.url));
const problems: string[] = [];

for (const p of checkWords(en)) problems.push(`words: ${p.key}: ${p.problem} (${p.detail})`);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (["node_modules", "dist", "generated", ".turbo", "coverage"].includes(name)) continue;
    const full = join(dir, name);
    if (statSync(full).isDirectory()) walk(full, out);
    else out.push(full);
  }
  return out;
}

// 2. Literal JSX text: text between tags that contains a letter and is not an expression.
// Allowed: single symbols and punctuation (·, —, •, ×, /, %), and the "{" expression form.
const JSX_TEXT = />\s*([^<>{}\n]*[A-Za-z][^<>{}\n]*?)\s*</g;
const ALLOW_JSX = [/^[•·—×/%()\s\d.,:-]*$/];
for (const file of walk(join(root, "apps/web/src")).filter(
  (f) => f.endsWith(".tsx") && !f.endsWith(".test.tsx"),
)) {
  const src = readFileSync(file, "utf8")
    // Ignore TypeScript generics and arrow functions such as `Array<string>` or `(a) => b < c`.
    .replace(/<([A-Z][A-Za-z]*|string|number|boolean|unknown|never|T|K)(\[\])?(,\s*[^>]+)?>/g, "")
    .replace(/=>\s*[^<]*</g, "");
  for (const m of src.matchAll(JSX_TEXT)) {
    const text = m[1]!.trim();
    if (!text || ALLOW_JSX.some((re) => re.test(text))) continue;
    // Skip code that only looks like text (comparisons, types).
    if (/[=;&|]|\b(const|return|if|let|import|export|function|typeof)\b/.test(text)) continue;
    // Ternaries between elements: `/> : q.error ? <`.
    if (/^[):?]/.test(text) || /\?\s*\(?$/.test(text)) continue;
    problems.push(`screen: ${relative(root, file)}: literal text "${text}" (use t("..."))`);
  }
}

// 3. Retired words anywhere in code or screens.
const RETIRED = /\b(bursar|marksheet|mark sheet|examination officer|exam officer)\b/i;
const codeRoots = ["apps", "packages", "prisma", "scripts"].map((d) => join(root, d));
for (const dir of codeRoots) {
  for (const file of walk(dir).filter((f) => /\.(ts|tsx|sql|html|css|json)$/.test(f))) {
    // Tests that prove the retired roles are absent may name them.
    if (file.endsWith(`words${sep}check.ts`) || file.endsWith("check-words.ts") || /\.test\.tsx?$/.test(file))
      continue;
    const lines = readFileSync(file, "utf8").split("\n");
    lines.forEach((line, i) => {
      if (RETIRED.test(line))
        problems.push(`retired word: ${relative(root, file)}:${i + 1}: ${line.trim().slice(0, 100)}`);
    });
  }
}

if (problems.length) {
  console.error(`Plain-English check failed (${problems.length}):`);
  for (const p of problems) console.error(`  - ${p}`);
  process.exit(1);
}
console.log(
  `Plain-English check passed: ${Object.keys(en).length} word keys, screens use word keys, no retired words.`,
);
