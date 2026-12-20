// The sending rules and provider adapters are tested in packages/sms; sending against the
// database (retries, history, delivery reports) is tested in apps/api/test/sms-delivery.test.ts.
import { describe, expect, it } from "vitest";
import { createSmsProvider } from "@educore/sms";

describe("worker SMS set-up", () => {
  it("uses the console provider unless another is chosen", () => {
    const log = { info: () => undefined, warn: () => undefined };
    expect(createSmsProvider({}, log).name).toBe("console");
  });
});
