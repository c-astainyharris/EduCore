import { en, type WordKey } from "./en.js";

export { en };
export type { WordKey };

export type WordVars = Record<string, string | number>;

/** Look up a plain-English string and fill {placeholders}. Unknown keys fail loudly in dev. */
export function t(key: WordKey, vars?: WordVars, overrides?: Partial<Record<WordKey, string>>): string {
  const template = overrides?.[key] ?? en[key];
  if (template === undefined) throw new Error(`Missing word: ${String(key)}`);
  if (!vars) return template;
  return template.replace(/\{(\w+)\}/g, (_, name: string) =>
    vars[name] === undefined ? `{${name}}` : String(vars[name]),
  );
}

export function isWordKey(x: string): x is WordKey {
  return Object.prototype.hasOwnProperty.call(en, x);
}
