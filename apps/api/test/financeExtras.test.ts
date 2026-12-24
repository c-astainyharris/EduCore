// Finance approvals and reports: FIN-11 fee reductions, FIN-12 bill cancellations,
// FIN-09 rejection, FIN-14 day-close history, FIN-15 arrears, 13.3 collections.
import { describe, expect, it } from "vitest";
import { adminSql, PHONES, signIn, studentByName } from "./helpers.js";

const bill = (studentId: string, extra: object = {}) => ({
  studentId,
  currency: "USD",
  dueOn: "2027-06-01",
  items: [{ name: "Test fee", amountMinor: 10000 }],
  ...extra,
});

const invoiceOf = async (studentName: [string, string]) => {
  const fin = await signIn(PHONES.finance);
  const st = await studentByName(...studentName);
  const made = await fin.post("/invoices", bill(st.id));
  expect(made.status).toBe(201);
  return { fin, st, invoice: made.body as { id: string; number: string; totalMinor: number } };
};

describe("fee reductions (FIN-11, SOD-01)", () => {
  it("ask, approve, and the balance drops; over-balance and double requests are refused", async () => {
    const { fin, st, invoice } = await invoiceOf(["Emmanuel", "Mulbah"]);
    const tooMuch = await fin.post(`/invoices/${invoice.id}/discounts`, {
      amountMinor: invoice.totalMinor + 1,
      reason: "Trying to reduce more than is owed.",
    });
    expect(tooMuch.status).toBe(400);

    const req = await fin.post(`/invoices/${invoice.id}/discounts`, {
      amountMinor: 2500,
      reason: "Sibling discount approved by the committee.",
    });
    expect(req.status).toBe(201);
    const again = await fin.post(`/invoices/${invoice.id}/discounts`, {
      amountMinor: 100,
      reason: "A second request while one waits.",
    });
    expect(again.status).toBe(409);

    const owner = await signIn(PHONES.owner);
    const ok = await owner.post(`/discounts/${req.body.id}/approve`, {});
    expect(ok.status).toBe(200);
    const st2 = (await owner.get(`/students/${st.id}/statement?currency=USD`)).body;
    const mine = st2.bills.find((b: { id: string }) => b.id === invoice.id);
    expect(mine.balanceMinor).toBe(7500);
    expect(mine.status).toBe("partly_paid"); // reduced but not paid
  });

  it("a refused reduction can be asked again, and a teacher cannot ask", async () => {
    const { fin, invoice } = await invoiceOf(["Kebeh", "Saye"]);
    const teacher = await signIn(PHONES.teacherMath);
    expect(
      (
        await teacher.post(`/invoices/${invoice.id}/discounts`, {
          amountMinor: 500,
          reason: "A teacher should not reduce fees.",
        })
      ).status,
    ).toBe(403);

    const req = await fin.post(`/invoices/${invoice.id}/discounts`, {
      amountMinor: 500,
      reason: "Request that will be refused by the owner.",
    });
    const owner = await signIn(PHONES.owner);
    const no = await owner.post(`/discounts/${req.body.id}/reject`, {
      reason: "The committee did not approve this one.",
    });
    expect(no.status).toBe(200);
    const again = await fin.post(`/invoices/${invoice.id}/discounts`, {
      amountMinor: 400,
      reason: "A fresh request after the refusal.",
    });
    expect(again.status).toBe(201);
    await owner.post(`/discounts/${again.body.id}/reject`, {
      reason: "Still not approved, keeping the books clean.",
    });
  });
});

describe("bill cancellations (FIN-12)", () => {
  it("a bill with money paid on it cannot be cancelled; a clean one can, and pending reductions close too", async () => {
    // The earliest due date so the payment below lands on this bill, not an older one.
    const fin0 = await signIn(PHONES.finance);
    const st = await studentByName("Emmanuel", "Mulbah");
    const made = await fin0.post(
      "/invoices",
      bill(st.id, { dueOn: "2027-01-15", items: [{ name: "Trip fee", amountMinor: 6000 }] }),
    );
    expect(made.status).toBe(201);
    const invoice = made.body as { id: string; number: string; totalMinor: number };
    const fin = fin0;
    // Put a payment on this bill so a cancellation must be refused.
    const paid = await fin.post(
      "/payments",
      {
        studentId: st.id,
        amountMinor: 1000,
        currency: "USD",
        method: "cash",
        receivedOn: "2026-12-14",
      },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(paid.status).toBe(201);
    const blocked = await fin.post(`/invoices/${invoice.id}/void-requests`, {
      reason: "Parent asked to cancel this bill entirely.",
    });
    expect(blocked.status).toBe(409);

    // A second, untouched bill can be cancelled; its waiting reduction is closed with it.
    const clean = await fin.post(
      "/invoices",
      bill(st.id, { items: [{ name: "Lost badge", amountMinor: 3000 }] }),
    );
    expect(clean.status).toBe(201);
    const red = await fin.post(`/invoices/${clean.body.id}/discounts`, {
      amountMinor: 1000,
      reason: "Reduction asked before the cancellation.",
    });
    expect(red.status).toBe(201);
    const req = await fin.post(`/invoices/${clean.body.id}/void-requests`, {
      reason: "The trip was called off, cancel the bill.",
    });
    expect(req.status).toBe(201);
    const owner = await signIn(PHONES.owner);
    const ok = await owner.post(`/invoice-void-requests/${req.body.id}/approve`, {});
    expect(ok.status).toBe(200);

    const list = await owner.get(`/invoices?studentId=${st.id}&status=void`);
    expect(list.body.data.some((b: { id: string }) => b.id === clean.body.id)).toBe(true);
    const disc = await adminSql<{ status: string }>("SELECT status FROM discounts WHERE id = $1", [
      red.body.id,
    ]);
    expect(disc[0]!.status).toBe("rejected");
    // The paid bill is untouched.
    const still = await owner.get(`/invoices?studentId=${st.id}&status=partly_paid`);
    expect(still.body.data.some((b: { id: string }) => b.id === invoice.id)).toBe(true);
  });

  it("a refused cancellation leaves the bill alone", async () => {
    const { fin, invoice } = await invoiceOf(["Junior", "Wesseh"]);
    const req = await fin.post(`/invoices/${invoice.id}/void-requests`, {
      reason: "Asked in error, the bill should stay.",
    });
    const owner = await signIn(PHONES.owner);
    expect(
      (
        await owner.post(`/invoice-void-requests/${req.body.id}/reject`, {
          reason: "The bill is correct, keep it.",
        })
      ).status,
    ).toBe(200);
    const check = await adminSql<{ status: string }>("SELECT status FROM invoices WHERE id = $1", [
      invoice.id,
    ]);
    expect(check[0]!.status).not.toBe("void");
  });
});

describe("one list of waiting approvals", () => {
  it("shows fee reductions and bill cancellations next to payment cancellations", async () => {
    const { fin, invoice } = await invoiceOf(["Kebeh", "Saye"]);
    await fin.post(`/invoices/${invoice.id}/discounts`, {
      amountMinor: 800,
      reason: "Waiting for the owner to see this list.",
    });
    const clean = await fin.post("/invoices", bill((await studentByName("Kebeh", "Saye")).id));
    await fin.post(`/invoices/${clean.body.id}/void-requests`, {
      reason: "Second bill also waiting for a decision.",
    });
    const owner = await signIn(PHONES.owner);
    const res = await owner.get("/approvals");
    expect(res.status).toBe(200);
    const kinds = res.body.data.map((a: { kind: string }) => a.kind);
    expect(kinds).toContain("fee_reduction");
    expect(kinds).toContain("bill_cancellation");
    const red = res.body.data.find((a: { kind: string }) => a.kind === "fee_reduction");
    expect(red.label).toBe(invoice.number);
    expect(red.amountMinor).toBe(800);
    expect(red.mine).toBe(false);
    // Clean up so later tests see a quiet list.
    await owner.post(`/discounts/${red.id}/approve`, {});
    const voidReq = res.body.data.find((a: { kind: string }) => a.kind === "bill_cancellation");
    await owner.post(`/invoice-void-requests/${voidReq.id}/approve`, {});
  });
});

describe("payment cancellation refusal (FIN-09)", () => {
  it("a refused reversal keeps the payment and says why", async () => {
    const fin = await signIn(PHONES.finance);
    const st = await studentByName("Emmanuel", "Mulbah");
    const paid = await fin.post(
      "/payments",
      {
        studentId: st.id,
        amountMinor: 700,
        currency: "USD",
        method: "cash",
        receivedOn: "2026-12-14",
      },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    const req = await fin.post(`/payments/${paid.body.paymentId}/reversal-requests`, {
      reason: "Asked by mistake during a busy day.",
    });
    const owner = await signIn(PHONES.owner);
    const no = await owner.post(`/reversals/${req.body.id}/reject`, {
      reason: "The payment is correct, the money was received.",
    });
    expect(no.status).toBe(200);
    const rows = await adminSql<{ status: string }>("SELECT status FROM payments WHERE id = $1", [
      paid.body.paymentId,
    ]);
    expect(rows[0]!.status).toBe("verified");
  });
});

describe("money reports", () => {
  it("arrears ages open bills by class and currency without mixing them (FIN-15)", async () => {
    const fin = await signIn(PHONES.finance);
    const res = await fin.get("/finance/arrears?currency=USD");
    expect(res.status).toBe(200);
    expect(res.body.asOf).toBe("2026-12-14");
    const row = res.body.data.find((r: { className: string | null }) => r.className === "Nursery 1");
    expect(row).toBeTruthy();
    expect(row.totalMinor).toBe(
      row.notYetDueMinor + row.days31to60Minor + row.days61to90Minor + row.over90Minor,
    );
    expect(row.totalMinor).toBeGreaterThan(0);
    // LRD is never inside the USD rows.
    expect(res.body.data.every((r: { currency: string }) => r.currency === "USD")).toBe(true);
    // A teacher cannot read the money reports.
    const teacher = await signIn(PHONES.teacherMath);
    expect((await teacher.get("/finance/arrears")).status).toBe(403);
  });

  it("collections groups money by day, method and currency (13.3)", async () => {
    const fin = await signIn(PHONES.finance);
    const res = await fin.get("/finance/collections?from=2026-12-14&to=2026-12-14");
    expect(res.status).toBe(200);
    const cashUsd = res.body.data.find(
      (r: { date: string; method: string; currency: string }) =>
        r.date === "2026-12-14" && r.method === "cash" && r.currency === "USD",
    );
    expect(cashUsd).toBeTruthy();
    expect(cashUsd.count).toBeGreaterThan(0);
    expect(cashUsd.totalMinor).toBeGreaterThan(0);
  });

  it("day-close history shows who closed and what was expected and counted (FIN-14)", async () => {
    const fin = await signIn(PHONES.finance);
    const close = await fin.post("/day-closes", {
      date: "2026-12-13",
      counted: [{ currency: "USD", countedMinor: 0 }],
    });
    expect(close.status).toBe(201);
    const list = await fin.get("/day-closes");
    expect(list.status).toBe(200);
    const mine = list.body.data.find((c: { id: string }) => c.id === close.body.id);
    expect(mine).toBeTruthy();
    expect(mine.date).toBe("2026-12-13");
    expect(mine.recorderName).toBeTruthy();
    const teacher = await signIn(PHONES.teacherMath);
    expect((await teacher.get("/day-closes")).status).toBe(403);
  });
});
