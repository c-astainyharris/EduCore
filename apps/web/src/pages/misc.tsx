import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ShieldCheck } from "lucide-react";
import { t, isWordKey } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { NotReady, PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";

const word = (k: string) => (isWordKey(k) ? t(k) : k);

export function ReportsPage() {
  return (
    <>
      <PageHeader title={t("nav.reports")} help={t("help.reports")} />
      <NotReady requirementIds="REP-01 – REP-06" />
    </>
  );
}

interface SmsDetail {
  id: string;
  status: string;
  toPhone: string;
  parts: number;
  attempts: number;
  provider: string | null;
  lastError: string | null;
  history: { status: string; at: string; provider: string | null; detail: string | null }[];
}

/** One message's states, oldest first, with the provider's own word where there is one (COM-02). */
function SmsHistoryDialog({ id, onClose }: { id: string | null; onClose: () => void }) {
  const q = useQuery({
    queryKey: ["sms", id],
    enabled: !!id,
    queryFn: () => api.get<SmsDetail>(`/sms-messages/${id}`),
  });
  return (
    <Dialog open={!!id} onOpenChange={(o) => (o ? undefined : onClose())} title={t("messages.history")}>
      {!q.data ? (
        <Skeleton className="h-24" />
      ) : (
        <div className="grid gap-3">
          <p className="text-sm text-ink-soft">
            <span className="font-mono">{q.data.toPhone}</span> · {t("messages.parts", { n: q.data.parts })}
            {q.data.provider ? ` · ${q.data.provider}` : ""}
          </p>
          <ol className="grid gap-2">
            {q.data.history.map((h, i) => (
              <li key={i} className="flex flex-wrap items-center gap-2 text-sm">
                <StatusBadge status={h.status} />
                <span className="tabular-nums text-ink-soft">{new Date(h.at).toLocaleString()}</span>
                {h.detail ? <span className="font-mono text-xs text-ink-soft">{h.detail}</span> : null}
              </li>
            ))}
          </ol>
          {q.data.status === "failed" ? <Alert tone="warning">{t("messages.failedHelp")}</Alert> : null}
        </div>
      )}
    </Dialog>
  );
}

export function MessagesPage() {
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["sms"],
    queryFn: () =>
      api.get<{
        data: {
          id: string;
          kind: string;
          status: string;
          toPhone: string;
          createdAt: string;
          sentAt: string | null;
        }[];
      }>("/sms-messages"),
  });
  return (
    <>
      <PageHeader title={t("nav.messages")} help={t("help.messages")} />
      <Card>
        {q.isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data!.data.length === 0 ? (
          <EmptyState title={t("empty.messages")} />
        ) : (
          <DataTable
            rows={q.data!.data}
            rowKey={(r) => r.id}
            onRowClick={(r) => setOpen(r.id)}
            mobileTitle={(r) => r.toPhone}
            columns={[
              {
                key: "to",
                header: t("messages.to"),
                cell: (r) => <span className="font-mono text-xs">{r.toPhone}</span>,
                hideOnMobile: true,
              },
              { key: "kind", header: t("messages.kind"), cell: (r) => word(`sms.kind_${r.kind}`) },
              {
                key: "when",
                header: t("messages.when"),
                cell: (r) => new Date(r.createdAt).toLocaleString(),
              },
              { key: "st", header: t("status.label"), cell: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
        )}
      </Card>
      <SmsHistoryDialog id={open} onClose={() => setOpen(null)} />
    </>
  );
}

interface SchoolInfo {
  name: string;
  code: string;
  county: string | null;
  phone: string | null;
  email: string | null;
  settings: Record<string, unknown>;
}

export function SettingsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const q = useQuery({ queryKey: ["school"], queryFn: () => api.get<SchoolInfo>("/school") });
  const [cutoff, setCutoff] = useState("");
  const [single, setSingle] = useState(false);
  const [studentsSeeFees, setStudentsSeeFees] = useState(false);
  const [delay, setDelay] = useState(0);
  const [conductRows, setConductRows] = useState(true);
  const [rollDueBy, setRollDueBy] = useState("10:00");
  const [reason, setReason] = useState("");
  useEffect(() => {
    const s = q.data?.settings;
    if (!s) return;
    setCutoff(String(s.sms_cutoff ?? "16:00"));
    setSingle(s.single_approver_mode === true);
    setStudentsSeeFees(s.students_see_fees === true);
    setDelay(Number(s.portal_release_delay_hours ?? 0));
    setConductRows(s.report_card_conduct_rows !== false);
    setRollDueBy(String(s.roll_due_by ?? "10:00"));
  }, [q.data]);
  const m = useMutation({
    mutationFn: () =>
      api.patch("/school/settings", {
        sms_cutoff: cutoff,
        single_approver_mode: single,
        students_see_fees: studentsSeeFees,
        portal_release_delay_hours: delay,
        report_card_conduct_rows: conductRows,
        roll_due_by: rollDueBy,
        reason,
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      setReason("");
      await qc.invalidateQueries({ queryKey: ["school"] });
    },
  });
  const edit = can("school.settings.manage");
  return (
    <>
      <PageHeader title={t("nav.settings")} help={t("help.settings")} />
      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : (
        <div className="space-y-5">
          <Card>
            <CardHeader
              title={q.data!.name}
              description={[q.data!.code, q.data!.county, q.data!.phone].filter(Boolean).join(" · ")}
            />
          </Card>
          <Card>
            <CardHeader title={t("settings.rules")} />
            <CardBody className="space-y-5">
              {m.error ? (
                <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
              ) : null}
              <Field label={t("settings.smsCutoff")} hint={t("settings.smsCutoffHint")}>
                {(p) => (
                  <Input
                    {...p}
                    type="time"
                    disabled={!edit}
                    value={cutoff}
                    onChange={(e) => setCutoff(e.target.value)}
                    className="max-w-[10rem]"
                  />
                )}
              </Field>
              <Field label={t("settings.rollDueBy")} hint={t("settings.rollDueByHint")}>
                {(p) => (
                  <Input
                    {...p}
                    type="time"
                    disabled={!edit}
                    value={rollDueBy}
                    onChange={(e) => setRollDueBy(e.target.value)}
                    className="max-w-[10rem]"
                  />
                )}
              </Field>
              <Field label={t("settings.releaseDelay")} hint={t("settings.releaseDelayHint")}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    min={0}
                    max={72}
                    disabled={!edit}
                    value={delay}
                    onChange={(e) => setDelay(Number(e.target.value))}
                    className="max-w-[10rem]"
                  />
                )}
              </Field>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5"
                  disabled={!edit}
                  checked={studentsSeeFees}
                  onChange={(e) => setStudentsSeeFees(e.target.checked)}
                />
                <span>
                  <span className="font-semibold">{t("settings.studentsSeeFees")}</span>
                  <span className="block text-sm text-ink-soft">{t("settings.studentsSeeFeesHint")}</span>
                </span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5"
                  disabled={!edit}
                  checked={conductRows}
                  onChange={(e) => setConductRows(e.target.checked)}
                />
                <span>
                  <span className="font-semibold">{t("settings.conductRows")}</span>
                  <span className="block text-sm text-ink-soft">{t("settings.conductRowsHint")}</span>
                </span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5"
                  disabled={!edit}
                  checked={single}
                  onChange={(e) => setSingle(e.target.checked)}
                />
                <span>
                  <span className="font-semibold">{t("settings.singleApprover")}</span>
                  <span className="block text-sm text-ink-soft">{t("settings.singleApproverHint")}</span>
                </span>
              </label>
              {edit ? (
                <>
                  <Field label={t("form.reason")} hint={t("settings.reasonHint")} required>
                    {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
                  </Field>
                  <Button
                    loading={m.isPending}
                    disabled={reason.trim().length < 5}
                    onClick={() => m.mutate()}
                  >
                    {t("action.save")}
                  </Button>
                </>
              ) : null}
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}

export function PlanPage() {
  const q = useQuery({
    queryKey: ["plan"],
    queryFn: () =>
      api.get<{
        plan: string;
        features: { code: string; word: string; state: string; until: string | null }[];
      }>("/school/plan"),
  });
  return (
    <>
      <PageHeader title={t("nav.plan")} help={t("help.plan")} />
      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : (
        <Card>
          <CardHeader
            title={word(`plan.${q.data!.plan}`)}
            icon={<ShieldCheck className="h-5 w-5" aria-hidden />}
            description={t("plan.contact")}
          />
          <ul className="divide-y divide-surface-line">
            {q.data!.features.map((f) => (
              <li key={f.code} className="flex items-center justify-between px-5 py-3">
                <span className="font-medium">{word(f.word)}</span>
                <span className="flex items-center gap-2">
                  {f.until ? (
                    <span className="text-sm text-ink-soft">
                      {t("plan.until", { date: f.until.slice(0, 10) })}
                    </span>
                  ) : null}
                  <StatusBadge status={f.state} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

export function NotFoundPage() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center">
      <h1 className="text-2xl font-bold">{t("app.notFound")}</h1>
      <p className="text-ink-soft">{t("app.notFoundHelp")}</p>
      <Button asChild>
        <Link to="/">{t("nav.overview")}</Link>
      </Button>
    </div>
  );
}
