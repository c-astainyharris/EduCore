// Fee set-up, bills for a class, payments to check, and receipt printing (FIN-01..03, FIN-05, FIN-07).
// Amounts are typed as money ("150.00") and sent as integer minor units; US$ and L$ stay apart.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Pencil, Plus, Printer, Receipt, Trash2 } from "lucide-react";
import { renderReceipt, type ReceiptData } from "@educore/pdf/browser";
import { CURRENCIES, formatMoney, toMinor, type Currency } from "@educore/shared";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { Money } from "@/components/ui/money";
import { useToast } from "@/components/ui/toast";
import { useLevels, type Level } from "./setup";
import { methodWord } from "./fees";

const errorText = (e: unknown) => (isApiError(e) ? e.message : t("error.INTERNAL"));
const minorToText = (m: number) => (m / 100).toFixed(2);

interface Structure {
  id: string;
  name: string;
  currency: Currency;
  covers: { kind: "class" | "level"; id: string; name: string };
  items: { id: string; name: string; amountMinor: number; dueOn: string }[];
  totalMinor: number;
  billsMade: number;
}
const useStructures = () =>
  useQuery({
    queryKey: ["fee-structures"],
    queryFn: () => api.get<{ year: { id: string; name: string }; data: Structure[] }>("/fee-structures"),
  });

// ------------------------------------------------------------------ fee set-up

export function FeeSetupPage() {
  const { can } = useSession();
  const q = useStructures();
  const [editing, setEditing] = useState<Structure | "new" | null>(null);
  return (
    <>
      <PageHeader
        title={t("nav.feeSetup")}
        help={t("help.feeSetup")}
        action={
          can("fee.setup") ? (
            <Button icon={<Plus className="h-5 w-5" aria-hidden />} onClick={() => setEditing("new")}>
              {t("fees.newStructure")}
            </Button>
          ) : null
        }
      />
      {q.isLoading ? (
        <Skeleton className="h-60" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data!.data.length === 0 ? (
        <Card>
          <EmptyState title={t("fees.noStructures")} />
        </Card>
      ) : (
        <div className="grid gap-5 lg:grid-cols-2">
          {q.data!.data.map((s) => (
            <Card key={s.id}>
              <CardHeader
                title={s.name}
                description={`${s.covers.kind === "class" ? t("fees.forClass") : t("fees.forLevel")}: ${s.covers.name} · ${q.data!.year.name}`}
                action={<Badge variant="info">{s.currency}</Badge>}
              />
              <ul className="divide-y divide-surface-line text-sm">
                {s.items.map((i) => (
                  <li key={i.id} className="flex items-center justify-between gap-3 px-5 py-2">
                    <span>
                      {i.name}
                      <span className="block text-xs text-ink-soft">
                        {t("money.dueOn")}: {i.dueOn}
                      </span>
                    </span>
                    <Money amountMinor={i.amountMinor} currency={s.currency} className="font-semibold" />
                  </li>
                ))}
              </ul>
              <CardBody className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-line">
                <span className="font-bold">
                  {t("money.total")}: <Money amountMinor={s.totalMinor} currency={s.currency} />
                </span>
                <span className="flex items-center gap-3 text-sm text-ink-soft">
                  {t("fees.billsMade", { count: s.billsMade })}
                  {can("fee.setup") && s.billsMade === 0 ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Pencil className="h-4 w-4" aria-hidden />}
                      onClick={() => setEditing(s)}
                    >
                      {t("action.change")}
                    </Button>
                  ) : null}
                </span>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      {editing ? (
        <StructureDialog structure={editing === "new" ? null : editing} onClose={() => setEditing(null)} />
      ) : null}
    </>
  );
}

interface Line {
  key: number;
  name: string;
  amount: string;
  dueOn: string;
}

function StructureDialog({ structure, onClose }: { structure: Structure | null; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const levels = useLevels();
  const [name, setName] = useState(structure?.name ?? "");
  const [covers, setCovers] = useState(structure ? `${structure.covers.kind}:${structure.covers.id}` : "");
  const [currency, setCurrency] = useState<Currency>(structure?.currency ?? "USD");
  const [lines, setLines] = useState<Line[]>(
    structure?.items.map((i, k) => ({
      key: k,
      name: i.name,
      amount: minorToText(i.amountMinor),
      dueOn: i.dueOn,
    })) ?? [{ key: 0, name: "", amount: "", dueOn: "" }],
  );
  const total = lines.reduce((s, l) => s + toMinor(l.amount), 0);
  const ready =
    name.trim().length >= 3 &&
    covers &&
    lines.every((l) => l.name.trim().length >= 2 && toMinor(l.amount) > 0 && l.dueOn);
  const save = useMutation({
    mutationFn: () => {
      const [kind, id] = covers.split(":");
      const body = {
        name,
        currency,
        ...(kind === "class" ? { classId: id } : { levelId: id }),
        items: lines.map((l) => ({ name: l.name.trim(), amountMinor: toMinor(l.amount), dueOn: l.dueOn })),
      };
      return structure ? api.put(`/fee-structures/${structure.id}`, body) : api.post("/fee-structures", body);
    },
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["fee-structures"] });
      onClose();
    },
  });
  const setLine = (key: number, patch: Partial<Line>) =>
    setLines((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={structure ? structure.name : t("fees.newStructure")}
      description={t("fees.structureHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {save.error ? <Alert tone="danger">{errorText(save.error)}</Alert> : null}
        <Field label={t("fees.structureName")} hint={t("fees.structureNameHint")} required>
          {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label={t("fees.covers")} required>
            {(p) => (
              <Select {...p} value={covers} onChange={(e) => setCovers(e.target.value)}>
                <option value="">{t("form.choose")}</option>
                {(levels.data?.data ?? []).map((l: Level) => (
                  <optgroup key={l.id} label={l.name}>
                    <option value={`level:${l.id}`}>{t("fees.wholeLevel", { level: l.name })}</option>
                    {l.classes.map((c) => (
                      <option key={c.id} value={`class:${c.id}`}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("form.currency")} hint={t("fees.currencyHint")} required>
            {(p) => (
              <Select {...p} value={currency} onChange={(e) => setCurrency(e.target.value as Currency)}>
                {CURRENCIES.map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </Select>
            )}
          </Field>
        </div>
        <fieldset className="space-y-3">
          <legend className="label">{t("fees.lines")}</legend>
          {lines.map((l, i) => (
            <div key={l.key} className="grid grid-cols-[1fr_7rem_9rem_auto] items-end gap-2">
              <Field label={i === 0 ? t("fees.lineName") : ""}>
                {(p) => (
                  <Input
                    {...p}
                    aria-label={t("fees.lineName")}
                    value={l.name}
                    placeholder={t("fees.lineNameHint")}
                    onChange={(e) => setLine(l.key, { name: e.target.value })}
                  />
                )}
              </Field>
              <Field label={i === 0 ? t("form.amount") : ""}>
                {(p) => (
                  <Input
                    {...p}
                    aria-label={t("form.amount")}
                    inputMode="decimal"
                    placeholder="0.00"
                    value={l.amount}
                    onChange={(e) => setLine(l.key, { amount: e.target.value })}
                  />
                )}
              </Field>
              <Field label={i === 0 ? t("money.dueOn") : ""}>
                {(p) => (
                  <Input
                    {...p}
                    aria-label={t("money.dueOn")}
                    type="date"
                    value={l.dueOn}
                    onChange={(e) => setLine(l.key, { dueOn: e.target.value })}
                  />
                )}
              </Field>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t("fees.removeLine")}
                disabled={lines.length === 1}
                icon={<Trash2 className="h-4 w-4" aria-hidden />}
                onClick={() => setLines((ls) => ls.filter((x) => x.key !== l.key))}
              />
            </div>
          ))}
          <div className="flex items-center justify-between">
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus className="h-4 w-4" aria-hidden />}
              onClick={() =>
                setLines((ls) => [
                  ...ls,
                  { key: Date.now(), name: "", amount: "", dueOn: ls.at(-1)?.dueOn ?? "" },
                ])
              }
            >
              {t("fees.addLine")}
            </Button>
            <span className="font-bold">
              {t("money.total")}: {formatMoney({ amountMinor: total, currency })}
            </span>
          </div>
        </fieldset>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ bills for a class

interface BillRow {
  id: string;
  number: string;
  studentId: string;
  studentName: string;
  currency: Currency;
  totalMinor: number;
  balanceMinor: number;
  dueOn: string;
  status: string;
}

export function BillsPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const levels = useLevels();
  const structures = useStructures();
  const sections = useMemo(
    () =>
      (levels.data?.data ?? []).flatMap((l) =>
        l.classes.flatMap((c) => c.sections.map((s) => ({ ...s, classId: c.id, levelId: l.id }))),
      ),
    [levels.data],
  );
  const [sectionId, setSectionId] = useState("");
  useEffect(() => {
    if (!sectionId && sections[0]) setSectionId(sections[0].id);
  }, [sections, sectionId]);
  const section = sections.find((s) => s.id === sectionId);
  const fitting = (structures.data?.data ?? []).filter(
    (s) =>
      section &&
      ((s.covers.kind === "class" && s.covers.id === section.classId) ||
        (s.covers.kind === "level" && s.covers.id === section.levelId)),
  );
  const [structureId, setStructureId] = useState("");
  useEffect(() => setStructureId(fitting[0]?.id ?? ""), [sectionId, structures.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const bills = useQuery({
    queryKey: ["bills", sectionId],
    queryFn: () => api.get<{ data: BillRow[] }>(`/invoices?sectionId=${sectionId}`),
    enabled: !!sectionId,
  });
  const [confirm, setConfirm] = useState(false);
  const bulk = useMutation({
    mutationFn: () =>
      api.post<{ created: number; skipped: number; currency: Currency; totalMinor: number }>(
        "/invoices/bulk",
        { feeStructureId: structureId, sectionId },
      ),
    onSuccess: async (r) => {
      setConfirm(false);
      toast("success", t("fees.billsResult", { created: r.created, skipped: r.skipped }));
      await qc.invalidateQueries({ queryKey: ["bills"] });
      await qc.invalidateQueries({ queryKey: ["fee-structures"] });
    },
    onError: (e) => {
      setConfirm(false);
      toast("danger", errorText(e));
    },
  });
  const chosen = fitting.find((s) => s.id === structureId);
  return (
    <>
      <PageHeader title={t("nav.bills")} help={t("help.bills")} />
      <Card className="mb-5">
        <CardBody className="grid gap-4 md:grid-cols-[1fr_1fr_auto] md:items-end">
          <Field label={t("portalAcc.class")} required>
            {(p) => (
              <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                {(levels.data?.data ?? []).map((l) => (
                  <optgroup key={l.id} label={l.name}>
                    {l.classes
                      .flatMap((c) => c.sections)
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("fees.structure")} required hint={fitting.length ? undefined : t("fees.noFitting")}>
            {(p) => (
              <Select
                {...p}
                value={structureId}
                disabled={!fitting.length}
                onChange={(e) => setStructureId(e.target.value)}
              >
                {fitting.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({formatMoney({ amountMinor: s.totalMinor, currency: s.currency })})
                  </option>
                ))}
              </Select>
            )}
          </Field>
          {can("invoice.create") ? (
            <Button
              icon={<Receipt className="h-5 w-5" aria-hidden />}
              disabled={!structureId}
              onClick={() => setConfirm(true)}
            >
              {t("fees.makeBills")}
            </Button>
          ) : null}
        </CardBody>
      </Card>
      <Card>
        {bills.isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : bills.error ? (
          <ErrorState error={bills.error} onRetry={() => void bills.refetch()} />
        ) : !bills.data?.data.length ? (
          <EmptyState title={t("empty.bills")} />
        ) : (
          <DataTable
            rows={bills.data.data}
            rowKey={(r) => r.id}
            onRowClick={(r) => navigate(`/fees?student=${r.studentId}`)}
            mobileTitle={(r) => r.studentName}
            columns={[
              {
                key: "name",
                header: t("students.name"),
                cell: (r) => <span className="font-semibold">{r.studentName}</span>,
                hideOnMobile: true,
              },
              {
                key: "no",
                header: t("money.billNumber"),
                cell: (r) => <span className="font-mono text-xs">{r.number}</span>,
              },
              { key: "due", header: t("money.dueOn"), cell: (r) => r.dueOn },
              {
                key: "total",
                header: t("money.total"),
                cell: (r) => <Money amountMinor={r.totalMinor} currency={r.currency} />,
                className: "text-right",
              },
              {
                key: "bal",
                header: t("money.balance"),
                cell: (r) => (
                  <Money amountMinor={r.balanceMinor} currency={r.currency} className="font-semibold" />
                ),
                className: "text-right",
              },
              { key: "st", header: t("status.label"), cell: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
        )}
      </Card>
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        message={t("fees.makeBillsConfirm", {
          name: chosen?.name ?? "",
          amount: chosen ? formatMoney({ amountMinor: chosen.totalMinor, currency: chosen.currency }) : "",
          section: section?.label ?? "",
        })}
        confirmLabel={t("fees.makeBills")}
        loading={bulk.isPending}
        onConfirm={() => bulk.mutate()}
      />
    </>
  );
}

// ------------------------------------------------------------------ payments to check

interface PaymentRow {
  id: string;
  studentId: string;
  studentName: string;
  amountMinor: number;
  currency: Currency;
  method: string;
  externalReference: string | null;
  receivedOn: string;
  recordedBy: string;
  mine: boolean;
}

export function CheckingPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["payments", "unverified"],
    queryFn: () => api.get<{ data: PaymentRow[] }>("/payments?status=unverified"),
  });
  const verify = useMutation({
    mutationFn: (id: string) => api.post(`/payments/${id}/verify`),
    onSuccess: async () => {
      toast("success", t("fees.checked"));
      await qc.invalidateQueries({ queryKey: ["payments"] });
    },
    onError: (e) => toast("danger", errorText(e)),
  });
  return (
    <>
      <PageHeader title={t("nav.checking")} help={t("help.checking")} />
      <Card>
        {q.isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data!.data.length ? (
          <EmptyState title={t("fees.nothingToCheck")} />
        ) : (
          <DataTable
            rows={q.data!.data}
            rowKey={(r) => r.id}
            mobileTitle={(r) => r.studentName}
            columns={[
              { key: "date", header: t("form.receivedOn"), cell: (r) => r.receivedOn },
              {
                key: "name",
                header: t("students.name"),
                cell: (r) => <span className="font-semibold">{r.studentName}</span>,
                hideOnMobile: true,
              },
              { key: "how", header: t("form.method"), cell: (r) => methodWord(r.method) },
              {
                key: "ref",
                header: t("form.reference"),
                cell: (r) => <span className="font-mono text-xs">{r.externalReference ?? "—"}</span>,
              },
              {
                key: "amt",
                header: t("form.amount"),
                cell: (r) => (
                  <Money amountMinor={r.amountMinor} currency={r.currency} className="font-semibold" />
                ),
                className: "text-right",
              },
              { key: "by", header: t("fees.recordedBy"), cell: (r) => r.recordedBy },
              {
                key: "act",
                header: <span className="sr-only">{t("action.more")}</span>,
                cell: (r) =>
                  r.mine ? (
                    <span className="text-xs text-ink-soft">{t("fees.someoneElseChecks")}</span>
                  ) : (
                    <Button
                      size="sm"
                      variant="success"
                      icon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
                      loading={verify.isPending && verify.variables === r.id}
                      onClick={() => verify.mutate(r.id)}
                    >
                      {t("fees.markChecked")}
                    </Button>
                  ),
              },
            ]}
          />
        )}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ receipt printing

/** Fetches the receipt details and prints the receipt layout (FIN-07). */
export function ReceiptButton({ paymentId }: { paymentId: string }) {
  const [html, setHtml] = useState<string | null>(null);
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const toast = useToast();
  const open = useMutation({
    mutationFn: () => api.get<ReceiptData>(`/payments/${paymentId}/receipt`),
    onSuccess: (d) => setHtml(renderReceipt(d)),
    onError: (e) => toast("danger", errorText(e)),
  });
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        icon={<Printer className="h-4 w-4" aria-hidden />}
        loading={open.isPending}
        onClick={() => open.mutate()}
      >
        {t("money.receipt")}
      </Button>
      {html ? (
        <Dialog
          open
          onOpenChange={(o) => !o && setHtml(null)}
          title={t("money.receipt")}
          footer={
            <>
              <Button variant="secondary" onClick={() => setHtml(null)}>
                {t("action.close")}
              </Button>
              <Button
                icon={<Printer className="h-4 w-4" aria-hidden />}
                onClick={() => frame?.contentWindow?.print()}
              >
                {t("action.printA4")}
              </Button>
            </>
          }
        >
          <iframe
            ref={setFrame}
            title={t("money.receipt")}
            srcDoc={html}
            sandbox="allow-same-origin allow-modals"
            className="h-[420px] w-full rounded-lg border border-surface-line bg-white"
          />
        </Dialog>
      ) : null}
    </>
  );
}
