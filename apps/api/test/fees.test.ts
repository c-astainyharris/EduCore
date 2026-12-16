// Fee structures, bills, extra money, payment checking and receipts (FIN-01, FIN-02, FIN-03, FIN-05, FIN-07, D11, D55).
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn, studentByName } from "./helpers.js";

const classId = async (name: string) =>
  (
    await adminSql<{ id: string }>(
      `SELECT c.id FROM classes c JOIN schools s ON s.id = c.school_id WHERE c.name = $1 AND s.code = 'SHA'`,
      [name],
    )
  )[0]!.id;
const sectionOf = async (className: string) =>
  (
    await adminSql<{ id: string }>(`SELECT id FROM sections WHERE class_id = $1 ORDER BY name LIMIT 1`, [
      await classId(className),
    ])
  )[0]!.id;
const activeIn = async (className: string) =>
  Number(
    (
      await adminSql<{ n: string }>(
        `SELECT count(*) AS n FROM enrollments e JOIN sections s ON s.id = e.section_id WHERE s.class_id = $1 AND e.status = 'active'`,
        [await classId(className)],
      )
    )[0]!.n,
  );

const tuition = (cls: string, extra: object = {}) => ({
  name: `${cls} tuition test ${Math.random().toString(36).slice(2, 7)}`,
  currency: "USD",
  items: [
    { name: "Tuition, 1st semester", amountMinor: 8000, dueOn: "2027-01-15" },
    { name: "Tuition, 2nd semester", amountMinor: 4000, dueOn: "2027-03-15" },
  ],
  ...extra,
});

describe("fee structures (FIN-01)", () => {
  it("lists this year's structures with their lines and how many bills each made", async () => {
    const s = await signIn(PHONES.finance);
    const res = await s.get("/fee-structures");
    expect(res.status).toBe(200);
    const usd = res.body.data.find((x: { name: string }) => x.name === "Grade 7 tuition 2026/2027");
    expect(usd.currency).toBe("USD");
    expect(usd.totalMinor).toBe(30000);
    expect(usd.items).toHaveLength(2);
    expect(usd.billsMade).toBeGreaterThan(0);
  });
  it("refuses a structure for both a class and a level, or neither", async () => {
    const s = await signIn(PHONES.finance);
    expect((await s.post("/fee-structures", tuition("x"))).status).toBe(400);
  });
  it("a teacher cannot see or make fee structures", async () => {
    const t = await signIn(PHONES.teacherMath);
    expect((await t.get("/fee-structures")).status).toBe(403);
    expect(
      (await t.post("/fee-structures", tuition("x", { classId: await classId("Grade 10") }))).status,
    ).toBe(403);
  });
});

describe("bills (FIN-02, FIN-03, D55)", () => {
  it("bills every student of a class once, and a second run makes no copies", async () => {
    const s = await signIn(PHONES.finance);
    const made = await s.post("/fee-structures", tuition("Grade 10", { classId: await classId("Grade 10") }));
    expect(made.status).toBe(201);
    const first = await s.post("/invoices/bulk", { feeStructureId: made.body.id });
    expect(first.status).toBe(200);
    expect(first.body.created).toBe(await activeIn("Grade 10"));
    expect(first.body.totalMinor).toBe(first.body.created * 12000);
    const again = await s.post("/invoices/bulk", { feeStructureId: made.body.id });
    expect(again.body.created).toBe(0);
    expect(again.body.skipped).toBe(first.body.created);

    const list = await s.get(`/invoices?feeStructureId=${made.body.id}`);
    expect(list.body.data).toHaveLength(first.body.created);
    const bill = list.body.data[0];
    expect(bill.number).toMatch(/^INV-2026-\d{5}$/);
    expect(bill.dueOn).toBe("2027-01-15"); // the earliest line's date
    expect(bill.balanceMinor).toBe(12000);

    // A structure with bills cannot change: reduce or cancel bills instead.
    const change = await s.put(
      `/fee-structures/${made.body.id}`,
      tuition("Grade 10", { classId: await classId("Grade 10") }),
    );
    expect(change.status).toBe(409);
  });

  it("a level-wide structure can be billed for one class section only", async () => {
    const s = await signIn(PHONES.finance);
    const [lvl] = await adminSql<{ id: string }>(
      `SELECT l.id FROM levels l JOIN classes c ON c.level_id = l.id WHERE c.name = 'Grade 7' LIMIT 1`,
    );
    const made = await s.post(
      "/fee-structures",
      tuition("Junior High", { levelId: lvl!.id, currency: "LRD" }),
    );
    const res = await s.post("/invoices/bulk", {
      feeStructureId: made.body.id,
      sectionId: await sectionOf("Grade 7"),
    });
    expect(res.status).toBe(200);
    expect(res.body.created).toBe(
      Number(
        (
          await adminSql<{ n: string }>(
            `SELECT count(*) AS n FROM enrollments WHERE section_id = $1 AND status = 'active'`,
            [await sectionOf("Grade 7")],
          )
        )[0]!.n,
      ),
    );
    expect(res.body.currency).toBe("LRD");
  });

  it("makes a one-off bill with its own lines and refuses a second bill from the same structure", async () => {
    const s = await signIn(PHONES.finance);
    const peter = await studentByName("Peter", "Doe");
    const own = await s.post("/invoices", {
      studentId: peter.id,
      currency: "LRD",
      dueOn: "2027-01-10",
      items: [{ name: "Lost library book", amountMinor: 75000 }],
    });
    expect(own.status).toBe(201);
    expect(own.body.totalMinor).toBe(75000);

    const [structure] = await adminSql<{ id: string }>(
      `SELECT id FROM fee_structures WHERE name = 'Grade 7 tuition 2026/2027'`,
    );
    const aaron = await studentByName("Aaron", "Toe");
    const dup = await s.post("/invoices", { studentId: aaron.id, feeStructureId: structure!.id });
    expect(dup.status).toBe(409);
    // Peter is in Grade 10, which the Grade 7 structure does not cover.
    const notCovered = await s.post("/invoices", { studentId: peter.id, feeStructureId: structure!.id });
    expect(notCovered.status).toBe(409);
  });

  it("puts extra money already paid toward a new bill in the same currency only (D11)", async () => {
    const s = await signIn(PHONES.finance);
    const kid = await studentByName("Baby", "Cooper"); // Nursery 1, no bills yet
    const paid = await s.post(
      "/payments",
      { studentId: kid.id, amountMinor: 5000, currency: "USD", method: "cash", receivedOn: "2026-12-14" },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(paid.status).toBe(201);
    let st = (await s.get(`/students/${kid.id}/statement`)).body;
    expect(st.extraPaid.USD).toBe(5000);

    const lrd = await s.post("/invoices", {
      studentId: kid.id,
      currency: "LRD",
      dueOn: "2027-01-31",
      items: [{ name: "Uniform", amountMinor: 200000 }],
    });
    expect(lrd.status).toBe(201);
    st = (await s.get(`/students/${kid.id}/statement`)).body;
    expect(st.extraPaid.USD).toBe(5000); // US$ credit never pays an L$ bill
    expect(st.owed.LRD).toBe(200000);

    const usd = await s.post("/invoices", {
      studentId: kid.id,
      currency: "USD",
      dueOn: "2027-01-31",
      items: [{ name: "Books", amountMinor: 12000 }],
    });
    st = (await s.get(`/students/${kid.id}/statement`)).body;
    expect(st.extraPaid.USD).toBe(0);
    expect(st.owed.USD).toBe(7000);
    const bill = st.bills.find((b: { id: string }) => b.id === usd.body.id);
    expect(bill.status).toBe("partly_paid");
  });
});

describe("checking non-cash payments (FIN-05, SOD-01)", () => {
  it("the person who recorded a mobile money payment cannot check it; another person can", async () => {
    const fin = await signIn(PHONES.finance);
    const st = await studentByName("Aaron", "Toe");
    const paid = await fin.post(
      "/payments",
      {
        studentId: st.id,
        amountMinor: 1500,
        currency: "USD",
        method: "mobile_money",
        externalReference: `MM-${Date.now()}`,
        receivedOn: "2026-12-14",
      },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(paid.status).toBe(201);
    const waiting = await fin.get("/payments?status=unverified");
    expect(
      waiting.body.data.some((p: { id: string; mine: boolean }) => p.id === paid.body.paymentId && p.mine),
    ).toBe(true);

    const self = await fin.post(`/payments/${paid.body.paymentId}/verify`);
    expect(self.status).toBe(403);
    expect(self.body.error.code).toBe("SELF_APPROVAL");

    const other = await signIn(PHONES.registrarFinance);
    expect((await other.post(`/payments/${paid.body.paymentId}/verify`)).status).toBe(200);
    expect((await other.post(`/payments/${paid.body.paymentId}/verify`)).status).toBe(409);
    const after = await fin.get("/payments?status=unverified");
    expect(after.body.data.some((p: { id: string }) => p.id === paid.body.paymentId)).toBe(false);
  });
});

describe("receipts (FIN-07)", () => {
  it("returns everything the printed receipt shows", async () => {
    const fin = await signIn(PHONES.finance);
    const st = await studentByName("Aaron", "Toe");
    const paid = await fin.post(
      "/payments",
      { studentId: st.id, amountMinor: 2050, currency: "USD", method: "cash", receivedOn: "2026-12-14" },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    const r = await fin.get(`/payments/${paid.body.paymentId}/receipt`);
    expect(r.status).toBe(200);
    expect(r.body.receiptNumber).toBe(paid.body.receiptNumber);
    expect(r.body.amount).toContain("20.50");
    expect(r.body.studentName).toBe("Aaron Toe");
    expect(r.body.paidToward.length).toBeGreaterThan(0);
    expect(r.body.waitingToCheck).toBe(false);
  });
});
