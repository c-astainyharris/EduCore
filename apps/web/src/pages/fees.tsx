import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ban, Check, Receipt, Search, Wallet } from "lucide-react";
import { CURRENCIES, toMinor, uuidv7, type Currency } from "@educore/shared";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Money } from "@/components/ui/money";
import { useToast } from "@/components/ui/toast";
import { fullName, useStudentSearch } from "./students";
import { ReceiptButton } from "./bills";
import { PdfDownloadButton } from "@/components/PdfDownload";

const METHOD_WORD = {
  cash: "money.methodCash",
  mobile_money: "money.methodMobile",
  bank_deposit: "money.methodBank",
  other: "money.methodOther",
} as const;
export const methodWord = (m: string) => t(METHOD_WORD[m as keyof typeof METHOD_WORD] ?? "money.methodOther");

export interface Statement {
  student: { id: string; name: string; admissionNumber: string };
  owed: Record<Currency, number>;
  extraPaid: Record<Currency, number>;
  bills: {
    id: string;
    number: string;
    currency: Currency;
    issuedOn: string;
    dueOn: string;
    totalMinor: number;
    balanceMinor: number;
    status: string;
  }[];
  payments: {
    id: string;
    currency: Currency;
    amountMinor: number;
    method: string;
    receivedOn: string;
    status: string;
    receiptNumber: string | null;
    receiptId: string | null;
  }[];
}

export function FeesPage() {
  const [params, setParams] = useSearchParams();
  const studentId = params.get("student") ?? "";
  const [q, setQ] = useState("");
  const search = useStudentSearch(q, !studentId && q.trim().length > 1);
  const { can } = useSession();
  const [payOpen, setPayOpen] = useState(false);
  const statement = useQuery({
    queryKey: ["statement", studentId],
    queryFn: () => api.get<Statement>(`/students/${studentId}/statement`),
    enabled: !!studentId,
  });

  return (
    <>
      <PageHeader
        title={t("nav.fees")}
        help={t("help.fees")}
        action={
          studentId && can("payment.record") ? (
            <Button
              variant="success"
              icon={<Wallet className="h-5 w-5" aria-hidden />}
              onClick={() => setPayOpen(true)}
            >
              {t("action.recordPayment")}
            </Button>
          ) : null
        }
      />
      {!studentId ? (
        <Card>
          <CardBody>
            <label className="relative block">
              <span className="sr-only">{t("students.search")}</span>
              <Search
                className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-faint"
                aria-hidden
              />
              <Input
                className="pl-10"
                type="search"
                placeholder={t("money.findStudent")}
                value={q}
                onChange={(e) => setQ(e.target.value)}
                autoFocus
              />
            </label>
          </CardBody>
          {search.data?.data.length ? (
            <ul className="divide-y divide-surface-line border-t border-surface-line">
              {search.data.data.map((s) => (
                <li key={s.id}>
                  <button
                    className="flex w-full items-center justify-between px-5 py-3 text-left hover:bg-surface-muted"
                    onClick={() => setParams({ student: s.id })}
                  >
                    <span className="font-semibold">{fullName(s)}</span>
                    <span className="text-sm text-ink-soft">
                      {s.admissionNumber} · {s.classLabel ?? "—"}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          ) : q.trim().length > 1 && search.data ? (
            <EmptyState title={t("empty.searchNoMatch")} />
          ) : null}
        </Card>
      ) : statement.isLoading ? (
        <Skeleton className="h-80" />
      ) : statement.error ? (
        <ErrorState error={statement.error} onRetry={() => void statement.refetch()} />
      ) : (
        <StatementView s={statement.data!} onChange={() => setParams({})} />
      )}
      {statement.data ? (
        <PaymentDialog open={payOpen} onOpenChange={setPayOpen} student={statement.data.student} />
      ) : null}
    </>
  );
}

function StatementView({ s, onChange }: { s: Statement; onChange: () => void }) {
  const { can } = useSession();
  const [cancelId, setCancelId] = useState<string | null>(null);
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={s.student.name}
          description={s.student.admissionNumber}
          action={
            <Button size="sm" variant="secondary" onClick={onChange}>
              {t("money.otherStudent")}
            </Button>
          }
        />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          {CURRENCIES.map((c) => (
            <div key={c} className="rounded-lg bg-surface-muted p-4">
              <div className="text-sm text-ink-soft">
                {t("money.owed")} · {c}
              </div>
              <Money amountMinor={s.owed[c]} currency={c} className="text-2xl font-bold" />
              {s.extraPaid[c] ? (
                <div className="mt-1 text-sm text-success-ink">
                  {t("money.extraPaid")}: <Money amountMinor={s.extraPaid[c]} currency={c} />
                </div>
              ) : null}
            </div>
          ))}
        </CardBody>
        <p className="px-5 pb-4 text-xs text-ink-faint">{t("money.keptApart")}</p>
      </Card>
      <Card>
        <CardHeader title={t("money.bills")} />
        {s.bills.length === 0 ? (
          <EmptyState title={t("empty.bills")} />
        ) : (
          <DataTable
            rows={s.bills}
            rowKey={(b) => b.id}
            mobileTitle={(b) => b.number}
            columns={[
              {
                key: "no",
                header: t("money.billNumber"),
                cell: (b) => <span className="font-mono text-xs">{b.number}</span>,
                hideOnMobile: true,
              },
              { key: "due", header: t("money.dueOn"), cell: (b) => b.dueOn },
              {
                key: "total",
                header: t("money.total"),
                cell: (b) => <Money amountMinor={b.totalMinor} currency={b.currency} />,
                className: "text-right",
              },
              {
                key: "bal",
                header: t("money.balance"),
                cell: (b) => (
                  <Money amountMinor={b.balanceMinor} currency={b.currency} className="font-semibold" />
                ),
                className: "text-right",
              },
              { key: "st", header: t("status.label"), cell: (b) => <StatusBadge status={b.status} /> },
            ]}
          />
        )}
      </Card>
      <Card>
        <CardHeader title={t("money.payments")} />
        {s.payments.length === 0 ? (
          <EmptyState title={t("money.noPayments")} />
        ) : (
          <DataTable
            rows={s.payments}
            rowKey={(p) => p.id}
            mobileTitle={(p) => p.receiptNumber ?? p.receivedOn}
            columns={[
              { key: "date", header: t("form.receivedOn"), cell: (p) => p.receivedOn },
              {
                key: "rc",
                header: t("money.receipt"),
                cell: (p) => <span className="font-mono text-xs">{p.receiptNumber ?? "—"}</span>,
              },
              { key: "how", header: t("form.method"), cell: (p) => methodWord(p.method) },
              {
                key: "amt",
                header: t("form.amount"),
                cell: (p) => (
                  <Money amountMinor={p.amountMinor} currency={p.currency} className="font-semibold" />
                ),
                className: "text-right",
              },
              { key: "st", header: t("status.label"), cell: (p) => <StatusBadge status={p.status} /> },
              {
                key: "rc2",
                header: <span className="sr-only">{t("money.receipt")}</span>,
                cell: (p) =>
                  p.receiptNumber ? (
                    <span className="flex gap-1">
                      <ReceiptButton paymentId={p.id} />
                      {p.receiptId ? <PdfDownloadButton path={`/receipts/${p.receiptId}/pdf`} /> : null}
                    </span>
                  ) : null,
              },
              {
                key: "x",
                header: <span className="sr-only">{t("action.more")}</span>,
                cell: (p) =>
                  can("reversal.request") && p.status !== "reversed" ? (
                    <Button
                      size="sm"
                      variant="ghost"
                      icon={<Ban className="h-4 w-4" aria-hidden />}
                      onClick={() => setCancelId(p.id)}
                    >
                      {t("action.cancelPayment")}
                    </Button>
                  ) : null,
              },
            ]}
          />
        )}
      </Card>
      <CancelDialog paymentId={cancelId} onClose={() => setCancelId(null)} />
    </div>
  );
}

function PaymentDialog({
  open,
  onOpenChange,
  student,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  student: Statement["student"];
}) {
  const qc = useQueryClient();
  const toast = useToast();
  // One key per form: pressing "Save" twice cannot record the payment twice (12.3).
  const [opKey, setOpKey] = useState(uuidv7());
  const [amount, setAmount] = useState("");
  const [currency, setCurrency] = useState<Currency>("USD");
  const [method, setMethod] = useState("cash");
  const [ref, setRef] = useState("");
  const [receivedOn, setReceivedOn] = useState(new Date().toISOString().slice(0, 10));
  const [done, setDone] = useState<{ receiptNumber: string } | null>(null);
  const minor = toMinor(amount);
  const m = useMutation({
    mutationFn: () =>
      api.post<{ receiptNumber: string }>(
        "/payments",
        {
          studentId: student.id,
          amountMinor: minor,
          currency,
          method,
          externalReference: method === "cash" ? null : ref.trim(),
          receivedOn,
        },
        { idempotencyKey: opKey },
      ),
    onSuccess: async (r) => {
      setDone(r);
      toast("success", t("money.paymentSaved", { receipt: r.receiptNumber }));
      await qc.invalidateQueries({ queryKey: ["statement", student.id] });
    },
  });
  const close = (o: boolean) => {
    onOpenChange(o);
    if (!o) {
      setDone(null);
      setAmount("");
      setRef("");
      setOpKey(uuidv7());
      m.reset();
    }
  };
  return (
    <Dialog
      open={open}
      onOpenChange={close}
      title={t("action.recordPayment")}
      description={student.name}
      footer={
        done ? (
          <Button onClick={() => close(false)}>{t("action.close")}</Button>
        ) : (
          <>
            <Button variant="secondary" onClick={() => close(false)}>
              {t("action.cancel")}
            </Button>
            <Button
              variant="success"
              loading={m.isPending}
              disabled={!minor || (method !== "cash" && !ref.trim())}
              onClick={() => m.mutate()}
            >
              {t("action.save")}
            </Button>
          </>
        )
      }
    >
      {done ? (
        <div className="flex flex-col items-center gap-2 py-4 text-center">
          <Receipt className="h-10 w-10 text-success" aria-hidden />
          <div className="text-sm text-ink-soft">{t("money.receipt")}</div>
          <div className="font-mono text-xl font-bold">{done.receiptNumber}</div>
        </div>
      ) : (
        <div className="space-y-4">
          {m.error ? (
            <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
          ) : null}
          <div className="grid grid-cols-3 gap-3">
            <div className="col-span-2">
              <Field label={t("form.amount")} required>
                {(p) => (
                  <Input
                    {...p}
                    inputMode="decimal"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="0.00"
                  />
                )}
              </Field>
            </div>
            <Field label={t("form.currency")} required>
              {(p) => (
                <Select {...p} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                  {CURRENCIES.map((c) => (
                    <option key={c}>{c}</option>
                  ))}
                </Select>
              )}
            </Field>
          </div>
          <Field label={t("form.method")} required>
            {(p) => (
              <Select {...p} value={method} onChange={(e) => setMethod(e.target.value)}>
                {["cash", "mobile_money", "bank_deposit", "other"].map((x) => (
                  <option key={x} value={x}>
                    {methodWord(x)}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {method !== "cash" ? (
            <Field label={t("form.reference")} required>
              {(p) => <Input {...p} value={ref} onChange={(e) => setRef(e.target.value)} />}
            </Field>
          ) : null}
          <Field label={t("form.receivedOn")} required>
            {(p) => (
              <Input {...p} type="date" value={receivedOn} onChange={(e) => setReceivedOn(e.target.value)} />
            )}
          </Field>
          <p className="text-sm text-ink-soft">{t("money.oldestFirst")}</p>
        </div>
      )}
    </Dialog>
  );
}

function CancelDialog({ paymentId, onClose }: { paymentId: string | null; onClose: () => void }) {
  const toast = useToast();
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: () => api.post(`/payments/${paymentId}/reversal-requests`, { reason }),
    onSuccess: () => {
      toast("success", t("money.cancelAsked"));
      setReason("");
      onClose();
    },
  });
  return (
    <Dialog
      open={paymentId !== null}
      onOpenChange={(o) => !o && onClose()}
      title={t("action.cancelPayment")}
      description={t("money.askCancelHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            variant="danger"
            loading={m.isPending}
            disabled={reason.trim().length < 10}
            onClick={() => m.mutate()}
          >
            {t("action.cancelPayment")}
          </Button>
        </>
      }
    >
      {m.error ? (
        <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
      ) : null}
      <Field label={t("form.reason")} hint={t("form.reasonHint")} required>
        {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
    </Dialog>
  );
}

interface Approvals {
  gradesheetsWaiting: number;
  data: {
    id: string;
    kind: string;
    reason: string;
    amountMinor: number;
    currency: Currency;
    createdAt: string;
    mine: boolean;
  }[];
}

export function ApprovalsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["approvals"], queryFn: () => api.get<Approvals>("/approvals") });
  const approve = useMutation({
    mutationFn: (id: string) => api.post(`/reversals/${id}/approve`, {}),
    onSuccess: async () => {
      toast("success", t("toast.approved"));
      await qc.invalidateQueries({ queryKey: ["approvals"] });
    },
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  return (
    <>
      <PageHeader title={t("nav.approvals")} help={t("help.approvals")} />
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : (
        <div className="space-y-5">
          {q.data!.gradesheetsWaiting ? (
            <Alert
              tone="info"
              action={
                <Button asChild size="sm" variant="secondary">
                  <a href="/gradesheets">{t("action.viewAll")}</a>
                </Button>
              }
            >
              {t("approvals.gradesheets", { count: q.data!.gradesheetsWaiting })}
            </Alert>
          ) : null}
          <Card>
            <CardHeader title={t("approvals.cancellations")} />
            {q.data!.data.length === 0 ? (
              <EmptyState title={t("empty.approvals")} />
            ) : (
              <ul className="divide-y divide-surface-line">
                {q.data!.data.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
                    <div>
                      <Money amountMinor={a.amountMinor} currency={a.currency} className="font-semibold" />
                      <div className="text-sm text-ink-soft">{a.reason}</div>
                    </div>
                    {a.mine ? (
                      <span className="text-sm text-ink-soft">{t("approvals.yourRequest")}</span>
                    ) : (
                      <Button
                        size="sm"
                        variant="success"
                        icon={<Check className="h-4 w-4" aria-hidden />}
                        loading={approve.isPending && approve.variables === a.id}
                        onClick={() => approve.mutate(a.id)}
                      >
                        {t("action.approve")}
                      </Button>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      )}
    </>
  );
}
