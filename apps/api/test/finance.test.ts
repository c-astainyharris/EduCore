// Fees and payments: T8, T9, T10, T14, T15 and the 12.3 transaction.
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn, studentByName } from "./helpers.js";

const pay = (studentId: string, amountMinor: number, extra: object = {}) => ({
  studentId,
  amountMinor,
  currency: "USD",
  method: "cash",
  receivedOn: "2026-12-14",
  ...extra,
});

describe("recording payments (12.3)", () => {
  it("allocates to the oldest bill and returns a receipt", async () => {
    const s = await signIn(PHONES.finance);
    const st = await studentByName("Ruth", "Gbassie");
    const before = (await s.get(`/students/${st.id}/statement?currency=USD`)).body.owed.USD;
    const res = await s.post("/payments", pay(st.id, 2500), { "Idempotency-Key": crypto.randomUUID() });
    expect(res.status).toBe(201);
    expect(res.body.receiptNumber).toMatch(/^RCP-\d{6}$/);
    const after = (await s.get(`/students/${st.id}/statement`)).body;
    expect(after.owed.USD).toBe(before - 2500);
    expect(after.owed.LRD).toBeGreaterThan(0); // the L$ bill is untouched (D10)
  });
  it("the same request twice = one payment, one receipt (T8)", async () => {
    const s = await signIn(PHONES.finance);
    const st = await studentByName("Daniel", "Kollie");
    const key = crypto.randomUUID();
    const a = await s.post("/payments", pay(st.id, 1000), { "Idempotency-Key": key });
    const b = await s.post("/payments", pay(st.id, 1000), { "Idempotency-Key": key });
    expect(b.body.paymentId).toBe(a.body.paymentId);
    expect(b.body.receiptNumber).toBe(a.body.receiptNumber);
    const rows = await adminSql("SELECT 1 FROM payments WHERE student_id = $1 AND amount_minor = 1000", [
      st.id,
    ]);
    expect(rows.length).toBe(1);
  });
  it("50 payments at once get consecutive unique receipt numbers (T10)", async () => {
    const s = await signIn(PHONES.finance);
    const ids = (
      await adminSql<{ id: string }>(
        `SELECT st.id FROM students st JOIN enrollments e ON e.student_id = st.id JOIN sections s ON s.id = e.section_id JOIN classes c ON c.id = s.class_id WHERE c.name = 'Grade 7' LIMIT 10`,
      )
    ).map((r) => r.id);
    const results = await Promise.all(
      Array.from({ length: 50 }, (_, i) =>
        s.post("/payments", pay(ids[i % ids.length]!, 100 + i), { "Idempotency-Key": crypto.randomUUID() }),
      ),
    );
    expect(results.map((r) => r.status).filter((x) => x !== 201)).toEqual([]);
    const nums = results.map((r) => Number(String(r.body.receiptNumber).slice(4))).sort((a, b) => a - b);
    expect(new Set(nums).size).toBe(50);
    expect(nums.at(-1)! - nums[0]!).toBe(49);
    const bad = await adminSql(
      "SELECT id FROM invoices WHERE balance_minor < 0 OR balance_minor > total_minor",
    );
    expect(bad).toEqual([]);
  });
  it("a payment on a closed day is refused (T14)", async () => {
    const s = await signIn(PHONES.registrarFinance);
    expect((await s.post("/day-closes", { date: "2026-12-11", counted: [] })).status).toBe(201);
    const st = await studentByName("Isaac", "Nyumah");
    const res = await s.post("/payments", pay(st.id, 500, { receivedOn: "2026-12-11" }), {
      "Idempotency-Key": crypto.randomUUID(),
    });
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe("DAY_CLOSED");
  });
  it("a duplicate mobile-money reference is refused (FIN-04)", async () => {
    const s = await signIn(PHONES.finance);
    const st = await studentByName("Isaac", "Nyumah");
    const body = pay(st.id, 700, { method: "mobile_money", externalReference: "MM-T-REF-1" });
    expect((await s.post("/payments", body, { "Idempotency-Key": crypto.randomUUID() })).status).toBe(201);
    const res = await s.post("/payments", body, { "Idempotency-Key": crypto.randomUUID() });
    expect(res.body.error.code).toBe("DUPLICATE_REFERENCE");
  });
  it("the database refuses a cross-currency allocation (T15)", async () => {
    await expect(
      adminSql(`INSERT INTO payment_allocations (id, school_id, payment_id, invoice_id, amount_minor)
        SELECT gen_random_uuid(), p.school_id, p.id, i.id, 1 FROM payments p JOIN invoices i ON i.student_id = p.student_id AND i.currency <> p.currency LIMIT 1`),
    ).rejects.toThrow(/CURRENCY_MISMATCH/);
  });
  it("saved payments cannot be edited (FIN-08)", async () => {
    await expect(
      adminSql(
        "UPDATE payments SET amount_minor = amount_minor + 1 WHERE id = (SELECT id FROM payments LIMIT 1)",
      ),
    ).rejects.toThrow(/IMMUTABLE_RECORD/);
  });
});

describe("cancelling a payment (FIN-09, SOD-01, T9)", () => {
  it("the person who asked cannot approve; another approver can, and balances are restored", async () => {
    const principal = await signIn(PHONES.principal);
    const me = await principal.get("/auth/me");
    // Give the principal the Finance Officer role too, so one person can both ask and approve.
    await adminSql(
      `INSERT INTO membership_roles (id, school_id, membership_id, role_id)
      SELECT gen_random_uuid(), m.school_id, m.id, '00000000-0000-7000-8000-000000000105' FROM school_memberships m WHERE m.user_id = $1`,
      [me.body.user.id],
    );
    const p2 = await signIn(PHONES.principal);
    const st = await studentByName("Aaron", "Toe");
    const before = (await p2.get(`/students/${st.id}/statement?currency=USD`)).body.owed.USD;
    const paid = await p2.post("/payments", pay(st.id, 3000), { "Idempotency-Key": crypto.randomUUID() });
    const req = await p2.post(`/payments/${paid.body.paymentId}/reversal-requests`, {
      reason: "Recorded for the wrong child.",
    });
    expect(req.status).toBe(201);
    const self = await p2.post(`/reversals/${req.body.id}/approve`, {});
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe("SELF_APPROVAL");
    const owner = await signIn(PHONES.owner);
    const ok = await owner.post(`/reversals/${req.body.id}/approve`, {});
    expect(ok.status).toBe(200);
    const after = (await owner.get(`/students/${st.id}/statement?currency=USD`)).body;
    expect(after.owed.USD).toBe(before);
    expect(after.payments.find((x: { id: string }) => x.id === paid.body.paymentId).status).toBe("reversed");
    // Put the principal back to their seeded roles for the tests that follow.
    await adminSql(
      `DELETE FROM membership_roles WHERE role_id = '00000000-0000-7000-8000-000000000105'
        AND membership_id IN (SELECT id FROM school_memberships WHERE user_id = $1)`,
      [me.body.user.id],
    );
  });
});
