// ESLint flat config for the whole monorepo.
import js from "@eslint/js";
import tseslint from "typescript-eslint";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default tseslint.config(
  {
    ignores: [
      "**/node_modules/**",
      "**/dist/**",
      "**/dev-dist/**",
      "**/coverage/**",
      "packages/db/src/generated/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
      "@typescript-eslint/consistent-type-imports": "error",
      "no-console": ["error", { allow: ["warn", "error"] }],
    },
  },
  {
    // Spec 4.2: modules use only the request's transaction client. The global
    // Prisma client may be imported only by the database layer and platform/auth code.
    files: ["apps/api/src/modules/**/*.ts"],
    ignores: ["apps/api/src/modules/auth/**", "apps/api/src/modules/platform/**"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@educore/db",
              importNames: ["getRootPrisma"],
              message: "Use the request transaction (ctx.tx). The global client bypasses tenant context.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["apps/web/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks },
    rules: { ...reactHooks.configs.recommended.rules },
  },
  {
    files: ["scripts/**/*.ts", "prisma/seed/**/*.ts", "apps/worker/src/**/*.ts", "apps/api/src/index.ts"],
    rules: { "no-console": "off" },
  },
);
