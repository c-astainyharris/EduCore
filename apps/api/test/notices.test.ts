// In-app notices (the bell): own list only, per-person read state, and the events
// that raise them — a refused fee reduction and a payment waiting to be checked.
import { describe, expect, it } from "vitest";
import { PHONES, signIn, studentByName } from "./helpers.js";

const bill = (studentId: string) => ({
  studentId,
  currency: "USD",
  dueOn: "2027-06-01",
  items: [{ name: "Notice test fee", amountMinor: 10000 }],
});

describe("notices", () => {
  it("a refused fee reduction reaches the requester; read state is theirs alone", async () => {
    const fin = await signIn(PHONES.finance);
    const owner = await signIn(PHONES.owner);
    const st = await studentByName("Isaac", "Nyumah");
    const inv = await fin.post("/invoices", bill(st.id));
    expect(inv.status).toBe(201);
    const req = await fin.post(`/invoices/${inv.body.id}/discounts`, {
      amountMinor: 1000,
      reason: "A reduction asked so the bell has something to show.",
    });
    expect(req.status).toBe(201);
    const no = await owner.post(`/discounts/${req.body.id}/reject`, {
      reason: "Refused so the requester sees the answer in the bell.",
    });
    expect(no.status).toBe(200);

    const list = await fin.get("/notices");
    expect(list.status).toBe(200);
    const mine = list.body.data.find(
      (n: { kind: string; title: string }) =>
        n.kind === "discount.decided" && n.title.includes(inv.body.number),
    );
    expect(mine).toBeTruthy();
    expect(mine.read).toBe(false);
    expect(mine.link).toContain("/fees");
    expect(list.body.unread).toBeGreaterThanOrEqual(1);

    // The approver does not see the requester's notice.
    const ownerList = await owner.get("/notices");
    expect(ownerList.body.data.some((n: { id: string }) => n.id === mine.id)).toBe(false);

    const read = await fin.post(`/notices/${mine.id}/read`);
    expect(read.status).toBe(200);
    const after = await fin.get("/notices");
    expect(after.body.data.find((n: { id: string }) => n.id === mine.id).read).toBe(true);

    // Another person's notice id cannot be marked through this session.
    const other = ownerList.body.data[0];
    if (other) {
      const steal = await fin.post(`/notices/${other.id}/read`);
      expect(steal.status).toBe(404);
    }
  });

  it("a mobile money payment rings the people who can check it, not the recorder", async () => {
    const fin = await signIn(PHONES.finance);
    const checker = await signIn(PHONES.registrarFinance);
    const st = await studentByName("Daniel", "Kollie");
    const paid = await fin.post(
      "/payments",
      {
        studentId: st.id,
        amountMinor: 1200,
        currency: "USD",
        method: "mobile_money",
        externalReference: `MM-NOTICE-${Date.now()}`,
        receivedOn: "2026-12-14",
      },
      { "Idempotency-Key": crypto.randomUUID() },
    );
    expect(paid.status).toBe(201);

    const list = await checker.get("/notices");
    const mine = list.body.data.find(
      (n: { kind: string; title: string }) =>
        n.kind === "payment.to_check" && n.title.includes(paid.body.receiptNumber),
    );
    expect(mine).toBeTruthy();
    expect(mine.read).toBe(false);
    expect(mine.link).toBe("/fees/checking");

    // The recorder is excluded: the same receipt never lands in their bell.
    const finList = await fin.get("/notices");
    expect(
      finList.body.data.some(
        (n: { kind: string; title: string }) =>
          n.kind === "payment.to_check" && n.title.includes(paid.body.receiptNumber),
      ),
    ).toBe(false);

    await checker.post("/notices/read-all");
    const after = await checker.get("/notices");
    expect(after.body.data.find((n: { id: string }) => n.id === mine.id).read).toBe(true);
  });

  it("parents have no notices", async () => {
    const parent = await signIn(PHONES.parent);
    expect((await parent.get("/notices")).status).toBe(403);
  });
});
