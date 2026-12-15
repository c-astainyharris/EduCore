// Development only: prints the current 6-digit security code for the seeded accounts.
// Usage: pnpm dev:code
import { totp } from "../apps/api/src/security/mfa.ts";
import { DEV_TOTP_SECRET } from "../prisma/seed/constants.ts";
import { assertNotProduction } from "./lib/env.ts";

assertNotProduction("print development security codes");
const left = 30 - (Math.floor(Date.now() / 1000) % 30);
console.log(`Security code: ${totp(DEV_TOTP_SECRET)}  (changes in ${left} seconds)`);
