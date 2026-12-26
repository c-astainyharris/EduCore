import { useEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Archive,
  CalendarCheck,
  FileSpreadsheet,
  FileText,
  History,
  ListChecks,
  Megaphone,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { t, isWordKey } from "@/words";
import { widestScope, type Currency } from "@educore/shared";
import { api, isApiError } from "@/services/api";
import { toPermissionSet, useSession } from "@/services/session";
import { downloadFrom } from "@/pages/attendanceReports";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Money } from "@/components/ui/money";
import { useToast } from "@/components/ui/toast";

const word = (k: string) => (isWordKey(k) ? t(k) : k);

interface AuditRow {
  id: string;
  at: string;
  action: string;
  targetType: string;
  targetId: string | null;
  selfApproved: boolean;
}

/** REP: a class or section list as Excel or CSV; the API logs every download. */
function ClassListCard() {
  const toast = useToast();
  const [target, setTarget] = useState("");
  const [busy, setBusy] = useState<"xlsx" | "csv" | null>(null);
  const levels = useQuery({
    queryKey: ["levels"],
    queryFn: () => api.get<{ data: Level[] }>("/levels"),
  });
  const param = target.startsWith("c:")
    ? `classId=${target.slice(2)}`
    : target.startsWith("s:")
      ? `sectionId=${target.slice(2)}`
      : "";
  const get = async (format: "xlsx" | "csv") => {
    if (!param) return;
    setBusy(format);
    try {
      await downloadFrom(`/api/v1/reports/class-list?${param}&format=${format}`, `class-list.${format}`);
    } catch {
      toast("danger", t("error.network"));
    } finally {
      setBusy(null);
    }
  };
  return (
    <Card>
      <CardHeader
        icon={<ListChecks className="h-5 w-5" aria-hidden />}
        title={t("reports.classList")}
        description={t("reports.classListHelp")}
      />
      <CardBody className="flex flex-wrap items-end gap-3">
        <div className="min-w-56 flex-1">
          <Field label={t("reports.pickTarget")}>
            {(p) => (
              <Select {...p} value={target} onChange={(e) => setTarget(e.target.value)}>
                <option value="">{t("reports.pickTarget")}</option>
                {(levels.data?.data ?? []).map((l) =>
                  l.classes.map((c) => (
                    <optgroup key={c.id} label={c.name}>
                      <option value={`c:${c.id}`}>
                        {t("reports.wholeClass")}: {c.name}
                      </option>
                      {c.sections.map((s) => (
                        <option key={s.id} value={`s:${s.id}`}>
                          {s.label}
                        </option>
                      ))}
                    </optgroup>
                  )),
                )}
              </Select>
            )}
          </Field>
        </div>
        <Button
          variant="secondary"
          disabled={!param}
          loading={busy === "xlsx"}
          icon={<FileSpreadsheet className="h-4 w-4" aria-hidden />}
          onClick={() => void get("xlsx")}
        >
          {t("attRep.excel")}
        </Button>
        <Button
          variant="secondary"
          disabled={!param}
          loading={busy === "csv"}
          icon={<FileText className="h-4 w-4" aria-hidden />}
          onClick={() => void get("csv")}
        >
          {t("attRep.csv")}
        </Button>
      </CardBody>
    </Card>
  );
}

function ReportLinkCard({
  icon,
  title,
  help,
  to,
}: {
  icon: ReactNode;
  title: Parameters<typeof t>[0];
  help: Parameters<typeof t>[0];
  to: string;
}) {
  return (
    <Card>
      <CardHeader icon={icon} title={t(title)} description={t(help)} />
      <CardBody>
        <Button asChild variant="secondary">
          <Link to={to}>{t("reports.open")}</Link>
        </Button>
      </CardBody>
    </Card>
  );
}

interface DataExport {
  id: string;
  status: string;
  requestedBy: string;
  createdAt: string;
  expiresAt: string | null;
  downloadedAt: string | null;
  error: string | null;
}

/** EXP-01/02: ask the worker for the school's full data ZIP, then download it once. */
function DataExportCard() {
  const toast = useToast();
  const qc = useQueryClient();
  const q = useQuery({
    queryKey: ["data-exports"],
    queryFn: () => api.get<{ data: DataExport[] }>("/exports"),
    refetchInterval: (query) =>
      query.state.data?.data.some((e) => e.status === "queued") ? 4000 : false,
  });
  const request = useMutation({
    mutationFn: () => api.post<{ data: { id: string; status: string } }>("/exports"),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ["data-exports"] }),
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  const getLink = useMutation({
    mutationFn: (id: string) =>
      api.get<{ ready: true; url: string; filename: string }>(`/exports/${id}/download`),
    onSuccess: (a) => window.location.assign(a.url),
    onError: (e) => {
      toast("danger", isApiError(e) ? e.message : t("error.INTERNAL"));
      void qc.invalidateQueries({ queryKey: ["data-exports"] });
    },
  });
  const statusWord = (e: DataExport): Parameters<typeof t>[0] => {
    if (e.status === "queued") return "reports.exportQueued";
    if (e.status === "failed") return "reports.exportFailed";
    if (e.downloadedAt) return "reports.exportDone";
    if (e.expiresAt && new Date(e.expiresAt).getTime() <= Date.now()) return "reports.exportExpired";
    return "reports.exportReady";
  };
  const downloadable = (e: DataExport) =>
    e.status === "ready" && !e.downloadedAt && (!e.expiresAt || new Date(e.expiresAt) > new Date());
  return (
    <Card>
      <CardHeader
        icon={<Archive className="h-5 w-5" aria-hidden />}
        title={t("reports.export")}
        description={t("reports.exportHelp")}
      />
      <CardBody className="grid gap-3">
        <div>
          <Button
            variant="secondary"
            loading={request.isPending}
            icon={<Archive className="h-4 w-4" aria-hidden />}
            onClick={() => request.mutate()}
          >
            {t("reports.exportRequest")}
          </Button>
        </div>
        {q.data && q.data.data.length === 0 ? (
          <p className="text-sm text-ink-soft">{t("reports.exportNone")}</p>
        ) : (
          <DataTable
            rows={q.data?.data ?? []}
            rowKey={(e) => e.id}
            columns={[
              {
                key: "when",
                header: t("reports.colWhen"),
                cell: (e) => new Date(e.createdAt).toLocaleString(),
              },
              {
                key: "by",
                header: t("reports.exportBy"),
                cell: (e) => e.requestedBy,
                hideOnMobile: true,
              },
              {
                key: "status",
                header: "",
                cell: (e) => (
                  <span className="flex flex-wrap items-center gap-2">
                    <Badge variant={e.status === "failed" ? "danger" : "neutral"}>
                      {t(statusWord(e))}
                    </Badge>
                    {downloadable(e) ? (
                      <Button
                        size="sm"
                        variant="ghost"
                        loading={getLink.isPending && getLink.variables === e.id}
                        onClick={() => getLink.mutate(e.id)}
                      >
                        {t("reports.exportDownload")}
                      </Button>
                    ) : null}
                  </span>
                ),
              },
            ]}
          />
        )}
        {(q.data?.data ?? []).some((e) => e.status === "queued") ? (
          <p className="text-sm text-ink-soft">{t("reports.exportWorking")}</p>
        ) : null}
      </CardBody>
    </Card>
  );
}

function ActivityCard() {
  const q = useQuery({
    queryKey: ["audit-logs"],
    queryFn: () => api.get<{ data: AuditRow[] }>("/audit-logs?limit=50"),
  });
  return (
    <Card>
      <CardHeader
        icon={<History className="h-5 w-5" aria-hidden />}
        title={t("reports.activity")}
        description={t("reports.activityHelp")}
      />
      {q.isLoading ? (
        <Skeleton className="m-4 h-32" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data!.data.length === 0 ? (
        <EmptyState title={t("reports.empty")} />
      ) : (
        <DataTable
          rows={q.data!.data}
          rowKey={(r) => r.id}
          columns={[
            {
              key: "when",
              header: t("reports.colWhen"),
              cell: (r) => new Date(r.at).toLocaleString(),
            },
            {
              key: "action",
              header: t("reports.colAction"),
              cell: (r) => <span className="font-mono text-xs">{r.action}</span>,
            },
            {
              key: "on",
              header: t("reports.colOn"),
              cell: (r) => `${r.targetType}${r.targetId ? ` · ${r.targetId.slice(0, 8)}` : ""}`,
              hideOnMobile: true,
            },
            {
              key: "flag",
              header: "",
              cell: (r) =>
                r.selfApproved ? (
                  <Badge variant="warning">{t("reports.selfApproved")}</Badge>
                ) : null,
              hideOnMobile: true,
            },
          ]}
        />
      )}
    </Card>
  );
}

export function ReportsPage() {
  const { can, me, feature } = useSession();
  const scope = widestScope(toPermissionSet(me), "student.read");
  const showClassList = scope === "all" || scope === "own";
  const showAttendance = feature("attendance") && can("attendance.mark");
  const showMoney = feature("fees") && (can("finance.read") || can("day.close"));
  const showActivity = can("audit.read");
  const showExport = can("data.export");
  return (
    <>
      <PageHeader title={t("nav.reports")} help={t("help.reports")} />
      <div className="grid gap-5 lg:grid-cols-2">
        {showClassList ? <ClassListCard /> : null}
        {showAttendance ? (
          <ReportLinkCard
            icon={<CalendarCheck className="h-5 w-5" aria-hidden />}
            title="reports.attendance"
            help="reports.attendanceHelp"
            to="/attendance/reports"
          />
        ) : null}
        {showMoney ? (
          <ReportLinkCard
            icon={<Wallet className="h-5 w-5" aria-hidden />}
            title="reports.money"
            help="reports.moneyHelp"
            to="/fees/reports"
          />
        ) : null}
        {showExport ? <DataExportCard /> : null}
        {showActivity ? <ActivityCard /> : null}
      </div>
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

interface Announcement {
  id: string;
  audience: { kind: string; classId?: string; sectionId?: string; studentIds?: string[] };
  body: string;
  segments: number;
  recipientCount: number;
  costMinor: number;
  sentByName: string | null;
  confirmedAt: string | null;
  createdAt: string;
  delivery: Record<string, number>;
}

interface Level {
  id: string;
  name: string;
  classes: {
    id: string;
    name: string;
    sections: { id: string; name: string; label: string }[];
  }[];
}

/** "Grade 7A" style labels for an announcement's audience, resolved through /levels. */
function audienceLabel(a: Announcement["audience"], levels: Level[] | undefined): string {
  if (a.kind === "all") return t("messages.audienceAll");
  if (a.kind === "students") return t("messages.audienceStudents", { n: a.studentIds?.length ?? 0 });
  for (const l of levels ?? [])
    for (const c of l.classes) {
      if (a.kind === "class" && c.id === a.classId) return c.name;
      for (const s of c.sections) if (a.kind === "section" && s.id === a.sectionId) return s.label;
    }
  return a.kind === "class" ? t("messages.audienceClass") : t("messages.audienceSection");
}

/** COM-01/03: write the text, preview recipients/parts/cost, then confirm the send. */
function AnnouncementDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [target, setTarget] = useState("all");
  const [body, setBody] = useState("");
  const [preview, setPreview] = useState<{
    key: string;
    data: {
      recipients: number;
      students: number;
      parts: number;
      costMinor: number;
      currency: Currency;
      pricePerPartMinor: number;
    };
  } | null>(null);
  const idemKey = useRef(crypto.randomUUID());
  const levels = useQuery({
    queryKey: ["levels"],
    queryFn: () => api.get<{ data: Level[] }>("/levels"),
    enabled: open,
  });
  const audience =
    target === "all"
      ? ({ kind: "all" } as const)
      : target.startsWith("c:")
        ? ({ kind: "class", classId: target.slice(2) } as const)
        : ({ kind: "section", sectionId: target.slice(2) } as const);
  const inputKey = `${target}${body}`;
  const previewOk = preview?.key === inputKey ? preview.data : null;
  const parts = body.length <= 160 ? 1 : Math.ceil(body.length / 153);

  const previewMut = useMutation({
    mutationFn: () =>
      api.post<{ data: NonNullable<typeof previewOk> }>("/announcements/preview", {
        audience,
        body,
      }),
    onSuccess: (r) => setPreview({ key: inputKey, data: r.data }),
  });
  const sendMut = useMutation({
    mutationFn: () =>
      api.post<{ data: { id: string } }>(
        "/announcements",
        { audience, body, confirm: true },
        { idempotencyKey: idemKey.current },
      ),
    onSuccess: async () => {
      toast("success", t("toast.announcementSent"));
      onClose();
      setBody("");
      setPreview(null);
      idemKey.current = crypto.randomUUID();
      await qc.invalidateQueries({ queryKey: ["announcements"] });
      await qc.invalidateQueries({ queryKey: ["sms"] });
    },
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? undefined : onClose())}
      title={t("messages.new")}
      wide
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={sendMut.isPending}
            disabled={!previewOk || !body.trim()}
            onClick={() => sendMut.mutate()}
          >
            {t("messages.sendNow")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        {sendMut.error ? (
          <Alert tone="danger">
            {isApiError(sendMut.error) ? sendMut.error.message : t("error.INTERNAL")}
          </Alert>
        ) : null}
        <Field label={t("messages.audience")} required>
          {(p) => (
            <Select {...p} value={target} onChange={(e) => setTarget(e.target.value)}>
              <option value="all">{t("messages.audienceAll")}</option>
              {(levels.data?.data ?? []).map((l) =>
                l.classes.map((c) => (
                  <optgroup key={c.id} label={c.name}>
                    <option value={`c:${c.id}`}>
                      {t("messages.audienceClass")}: {c.name}
                    </option>
                    {c.sections.map((s) => (
                      <option key={s.id} value={`s:${s.id}`}>
                        {t("messages.audienceSection")}: {s.label}
                      </option>
                    ))}
                  </optgroup>
                )),
              )}
            </Select>
          )}
        </Field>
        <Field label={t("messages.text")} hint={t("messages.textHint")} required>
          {(p) => (
            <Textarea
              {...p}
              maxLength={459}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              placeholder={t("messages.text")}
            />
          )}
        </Field>
        <p className="text-sm text-ink-soft">
          {t("messages.parts", { n: parts })} · {body.length}/459
        </p>
        <div>
          <Button
            variant="secondary"
            loading={previewMut.isPending}
            disabled={!body.trim()}
            onClick={() => {
              setPreview(null);
              previewMut.mutate();
            }}
          >
            {t("messages.preview")}
          </Button>
        </div>
        {previewMut.error ? (
          <Alert tone="danger">
            {isApiError(previewMut.error) ? previewMut.error.message : t("error.INTERNAL")}
          </Alert>
        ) : null}
        {previewOk ? (
          <Card>
            <CardBody className="grid gap-2 text-sm">
              <p>
                <span className="font-semibold">{t("messages.recipients", { n: previewOk.recipients })}</span>
                {" · "}
                {t("messages.students", { n: previewOk.students })}
                {" · "}
                {t("messages.parts", { n: previewOk.parts })}
              </p>
              <p>
                {t("messages.cost")}:{" "}
                {previewOk.pricePerPartMinor > 0 ? (
                  <Money
                    amountMinor={previewOk.costMinor}
                    currency={previewOk.currency}
                    className="font-semibold"
                  />
                ) : (
                  <span className="text-ink-soft">{t("messages.noPrice")}</span>
                )}
              </p>
              <p className="text-ink-soft">{t("messages.sendHelp")}</p>
            </CardBody>
          </Card>
        ) : null}
      </div>
    </Dialog>
  );
}

export function MessagesPage() {
  const [open, setOpen] = useState<string | null>(null);
  const [compose, setCompose] = useState(false);
  const { can } = useSession();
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
  const anns = useQuery({
    queryKey: ["announcements"],
    queryFn: () => api.get<{ data: Announcement[] }>("/announcements"),
  });
  const levels = useQuery({
    queryKey: ["levels"],
    queryFn: () => api.get<{ data: Level[] }>("/levels"),
  });
  return (
    <>
      <PageHeader
        title={t("nav.messages")}
        help={t("help.messages")}
        action={
          can("announcement.send") ? (
            <Button icon={<Megaphone className="h-4 w-4" aria-hidden />} onClick={() => setCompose(true)}>
              {t("messages.new")}
            </Button>
          ) : undefined
        }
      />
      <div className="space-y-5">
        <Card>
          <CardHeader title={t("announcements.title")} />
          {anns.isLoading ? (
            <Skeleton className="m-4 h-24" />
          ) : anns.error ? (
            <ErrorState error={anns.error} onRetry={() => void anns.refetch()} />
          ) : anns.data!.data.length === 0 ? (
            <EmptyState title={t("announcements.empty")} />
          ) : (
            <ul className="divide-y divide-surface-line">
              {anns.data!.data.map((a) => (
                <li key={a.id} className="px-5 py-4">
                  <p className="font-medium">{a.body}</p>
                  <p className="mt-1 text-sm text-ink-soft">
                    {new Date(a.createdAt).toLocaleString()} · {audienceLabel(a.audience, levels.data?.data)}{" "}
                    · {t("messages.recipients", { n: a.recipientCount })}
                    {a.sentByName ? ` · ${a.sentByName}` : ""}
                  </p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-sm">
                    <Money amountMinor={a.costMinor} currency="USD" />
                    {Object.entries(a.delivery).map(([st, n]) => (
                      <span key={st} className="inline-flex items-center gap-1">
                        <StatusBadge status={st} />
                        <span className="tabular-nums text-ink-soft">×{n}</span>
                      </span>
                    ))}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </Card>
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
      </div>
      <SmsHistoryDialog id={open} onClose={() => setOpen(null)} />
      <AnnouncementDialog open={compose} onClose={() => setCompose(false)} />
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
  const [smsPrice, setSmsPrice] = useState(0);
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
    setSmsPrice(Number(s.sms_price_per_part_minor ?? 0));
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
        sms_price_per_part_minor: smsPrice,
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
              <Field label={t("settings.smsPrice")} hint={t("settings.smsPriceHint")}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    min={0}
                    max={1000000}
                    disabled={!edit}
                    value={smsPrice}
                    onChange={(e) => setSmsPrice(Number(e.target.value))}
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
