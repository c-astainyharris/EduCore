// Parent page and student page (release 1, spec 13.6). Read-only, released results only.
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { ArrowLeft, ChevronRight, Printer } from "lucide-react";
import type { ReportCardData } from "@educore/pdf/browser";
import type { Currency } from "@educore/shared";
import { t, isWordKey } from "@/words";
import { api } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/badge";
import { Tabs } from "@/components/ui/tabs";
import { Money } from "@/components/ui/money";
import { DataTable } from "@/components/ui/table";
import { Button } from "@/components/ui/button";
import { CardPrintDialog } from "./documents";
import { PdfDownloadButton } from "@/components/PdfDownload";
import { BarChart, LineChart } from "@/components/DashboardCharts";

interface Child {
  id: string;
  firstName: string;
  lastName: string;
  classLabel: string | null;
  todayAttendance: string | null;
  owed: Record<Currency, number> | null;
}

export function PortalHomePage() {
  const { me } = useSession();
  const q = useQuery({
    queryKey: ["portal-students"],
    queryFn: () => api.get<{ data: Child[] }>("/portal/students"),
  });
  const start = new Date().toISOString().slice(0, 10);
  const endDate = new Date();
  endDate.setDate(endDate.getDate() + 30);
  const calendar = useQuery({
    queryKey: ["portal-calendar", start],
    queryFn: () =>
      api.get<{ data: { id: string; title: string; startDate: string; endDate: string; category: string }[] }>(
        `/calendar/events?startDate=${start}&endDate=${endDate.toISOString().slice(0, 10)}`,
      ),
  });
  const isParent = me?.portalRole === "parent";
  return (
    <>
      <PageHeader
        title={isParent ? t("portal.myChildren") : t("portal.myPage")}
        help={t(isParent ? "help.children" : "help.myPage")}
      />
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data!.data.length === 0 ? (
        <Card>
          <EmptyState title={t("empty.children")} />
        </Card>
      ) : (
        <>
          {calendar.data?.data.length ? (
            <Card className="mb-5">
              <CardBody>
                <p className="mb-3 font-semibold">Upcoming school events</p>
                <ul className="divide-y divide-surface-line">
                  {calendar.data.data.slice(0, 5).map((event) => (
                    <li key={event.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                      <span className="font-medium">{event.title}</span>
                      <span className="shrink-0 text-ink-soft">{event.startDate}</span>
                    </li>
                  ))}
                </ul>
              </CardBody>
            </Card>
          ) : null}
          <ul className="space-y-3">
            {q.data!.data.map((c) => (
              <li key={c.id}>
              <Link
                to={`/p/students/${c.id}`}
                className="card flex items-center gap-4 p-5 hover:border-brand"
              >
                <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-50 text-lg font-bold text-brand">
                  {c.firstName[0]}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-lg font-semibold">
                    {c.firstName} {c.lastName}
                  </span>
                  <span className="block text-sm text-ink-soft">{c.classLabel ?? "—"}</span>
                  <span className="mt-2 flex flex-wrap items-center gap-3 text-sm">
                    <span className="flex items-center gap-1">
                      {t("portal.today")}:{" "}
                      {c.todayAttendance ? (
                        <StatusBadge status={c.todayAttendance} />
                      ) : (
                        <span className="text-ink-faint">{t("portal.noRollYet")}</span>
                      )}
                    </span>
                    {c.owed ? (
                      <span>
                        {t("money.owed")}:{" "}
                        <Money amountMinor={c.owed.USD} currency="USD" className="font-semibold" /> ·{" "}
                        <Money amountMinor={c.owed.LRD} currency="LRD" className="font-semibold" />
                      </span>
                    ) : null}
                  </span>
                </span>
                <ChevronRight className="h-5 w-5 text-ink-faint" aria-hidden />
              </Link>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

type Tab = "attendance" | "results" | "cards" | "fees" | "messages" | "charts";

export function PortalStudentPage() {
  const { id = "" } = useParams();
  const { me, feature } = useSession();
  const [tab, setTab] = useState<Tab>("attendance");
  const kids = useQuery({
    queryKey: ["portal-students"],
    queryFn: () => api.get<{ data: Child[] }>("/portal/students"),
  });
  const child = kids.data?.data.find((c) => c.id === id);
  const showFees = !!child?.owed;
  const tabs: { key: Tab; label: string }[] = [];
  if (feature("attendance")) tabs.push({ key: "attendance", label: t("nav.attendance") });
  if (feature("grades")) tabs.push({ key: "results", label: t("nav.results") });
  tabs.push({ key: "charts", label: "Charts" });
  if (feature("report_cards")) tabs.push({ key: "cards", label: t("nav.reportCards") });
  if (showFees) tabs.push({ key: "fees", label: t("nav.fees") });
  if (feature("sms_announcements") || feature("sms_absence"))
    tabs.push({ key: "messages", label: t("nav.messages") });
  const active = tabs.some((x) => x.key === tab) ? tab : tabs[0]?.key;
  return (
    <>
      <PageHeader
        back={
          me?.portalRole === "parent" ? (
            <Link
              to="/p"
              className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-action hover:underline"
            >
              <ArrowLeft className="h-4 w-4" aria-hidden />
              {t("portal.myChildren")}
            </Link>
          ) : null
        }
        title={child ? `${child.firstName} ${child.lastName}` : <Skeleton className="h-8 w-48" />}
        help={child?.classLabel ?? undefined}
      />
      {active ? (
        <Tabs tabs={tabs} value={active} onChange={setTab}>
          {active === "attendance" ? <PortalAttendance id={id} /> : null}
          {active === "results" ? <PortalResults id={id} /> : null}
          {active === "cards" ? <PortalCards id={id} /> : null}
          {active === "fees" ? <PortalFees id={id} /> : null}
          {active === "messages" ? <PortalMessages id={id} /> : null}
          {active === "charts" ? <PortalCharts id={id} /> : null}
        </Tabs>
      ) : (
        <Card>
          <EmptyState title={t("portal.nothingShared")} />
        </Card>
      )}
    </>
  );
}

function PortalCharts({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["portal-charts", id],
    queryFn: () =>
      api.get<{
        attendance: { date: string; present: number; absent: number; late: number; excused: number }[] | null;
        performance: { label: string; average: number; count: number }[] | null;
      }>(`/portal/students/${id}/charts?days=90`),
  });
  if (q.isLoading) return <Skeleton className="h-64" />;
  if (q.error) return <ErrorState error={q.error} />;
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      {q.data?.attendance ? (
        <Card>
          <CardBody>
            <LineChart
              title="Attendance history"
              labels={q.data.attendance.map((d) => d.date.slice(5))}
              series={[
                { label: "Present", values: q.data.attendance.map((d) => d.present), color: "#16a34a" },
                { label: "Absent", values: q.data.attendance.map((d) => d.absent), color: "#dc2626" },
                { label: "Late", values: q.data.attendance.map((d) => d.late), color: "#f59e0b" },
              ]}
            />
          </CardBody>
        </Card>
      ) : null}
      {q.data?.performance ? (
        <Card>
          <CardBody>
            <BarChart
              title="Subject performance"
              valueSuffix="%"
              data={q.data.performance.map((d) => ({ label: d.label, value: d.average }))}
            />
          </CardBody>
        </Card>
      ) : null}
    </div>
  );
}

function PortalAttendance({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["portal-att", id],
    queryFn: () => api.get<{ data: { date: string; status: string }[] }>(`/portal/students/${id}/attendance`),
  });
  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data!.data.length)
    return (
      <Card>
        <EmptyState title={t("empty.attendance")} />
      </Card>
    );
  return (
    <Card>
      <ul className="divide-y divide-surface-line">
        {q.data!.data.map((r) => (
          <li key={r.date} className="flex items-center justify-between px-5 py-3">
            <span>{r.date}</span>
            <StatusBadge status={r.status} />
          </li>
        ))}
      </ul>
    </Card>
  );
}

function PortalResults({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["portal-results", id],
    queryFn: () =>
      api.get<{ data: { subject: string; period: string; display: number | null; grade: string | null }[] }>(
        `/portal/students/${id}/results`,
      ),
  });
  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data!.data.length)
    return (
      <Card>
        <EmptyState title={t("portal.noResultsYet")} />
      </Card>
    );
  return (
    <Card>
      <DataTable
        rows={q.data!.data}
        rowKey={(r) => r.subject + r.period}
        mobileTitle={(r) => r.subject}
        columns={[
          {
            key: "s",
            header: t("grades.subject"),
            cell: (r) => <span className="font-semibold">{r.subject}</span>,
            hideOnMobile: true,
          },
          { key: "p", header: t("grades.period"), cell: (r) => r.period },
          {
            key: "d",
            header: t("portal.result"),
            cell: (r) => <span className="font-semibold tabular-nums">{r.display ?? r.grade ?? "—"}</span>,
          },
        ]}
      />
    </Card>
  );
}

/** The student's report cards: there once every grade for the term is sent in and released. Print at home. */
function PortalCards({ id }: { id: string }) {
  const [open, setOpen] = useState<string | null>(null);
  const q = useQuery({
    queryKey: ["portal-cards", id],
    queryFn: () =>
      api.get<{ data: { id: string; term: string; reference: string; version: number; issuedOn: string }[] }>(
        `/portal/students/${id}/report-cards`,
      ),
  });
  const card = useQuery({
    queryKey: ["portal-card", open],
    queryFn: () => api.get<{ snapshot: ReportCardData }>(`/portal/report-cards/${open}`),
    enabled: !!open,
  });
  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data!.data.length)
    return (
      <Card>
        <EmptyState title={t("cards.none")} />
      </Card>
    );
  return (
    <Card>
      <ul className="divide-y divide-surface-line">
        {q.data!.data.map((c) => (
          <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
            <span>
              <span className="font-semibold">{c.term}</span>
              <span className="block font-mono text-xs text-ink-soft">
                {c.reference} · {c.issuedOn}
              </span>
            </span>
            <Button
              size="sm"
              icon={<Printer className="h-4 w-4" aria-hidden />}
              onClick={() => setOpen(c.id)}
            >
              {t("cards.print")}
            </Button>
          </li>
        ))}
      </ul>
      {open ? (
        <CardPrintDialog
          title={t("cards.print")}
          snapshot={card.data?.snapshot}
          error={card.error}
          onClose={() => setOpen(null)}
          pdfPath={`/portal/report-cards/${open}/pdf`}
        />
      ) : null}
    </Card>
  );
}

/** School messages for this child: texts the school sent to the parents, last 90 days (13.6.2). */
function PortalMessages({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["portal-messages", id],
    queryFn: () =>
      api.get<{
        data: { id: string; kind: string; body: string; status: string; at: string }[];
      }>(`/portal/students/${id}/messages`),
  });
  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error) return <ErrorState error={q.error} />;
  if (!q.data!.data.length)
    return (
      <Card>
        <EmptyState title={t("empty.messages")} />
      </Card>
    );
  const kindLabel = (kind: string) => {
    const k = `sms.kind_${kind}`;
    return isWordKey(k) ? t(k) : kind;
  };
  return (
    <Card>
      <ul className="divide-y divide-surface-line">
        {q.data!.data.map((m) => (
          <li key={m.id} className="px-5 py-4">
            <p className="text-sm text-ink-soft">
              {new Date(m.at).toLocaleString()} · {kindLabel(m.kind)}
            </p>
            <p className="mt-1 whitespace-pre-line">{m.body}</p>
            <p className="mt-1">
              <StatusBadge status={m.status} />
            </p>
          </li>
        ))}
      </ul>
    </Card>
  );
}

function PortalFees({ id }: { id: string }) {
  const q = useQuery({
    queryKey: ["portal-fees", id],
    queryFn: () =>
      api.get<{
        owed: Record<Currency, number>;
        bills: {
          number: string;
          currency: Currency;
          totalMinor: number;
          balanceMinor: number;
          dueOn: string;
          status: string;
        }[];
        payments: {
          currency: Currency;
          amountMinor: number;
          receivedOn: string;
          status: string;
          receiptId: string | null;
        }[];
      }>(`/portal/students/${id}/statement`),
  });
  if (q.isLoading) return <Skeleton className="h-40" />;
  if (q.error) return <ErrorState error={q.error} />;
  const s = q.data!;
  return (
    <div className="space-y-4">
      <Card>
        <CardBody className="grid grid-cols-2 gap-4">
          {(["USD", "LRD"] as const).map((c) => (
            <div key={c}>
              <div className="text-sm text-ink-soft">
                {t("money.owed")} · {c}
              </div>
              <Money amountMinor={s.owed[c]} currency={c} className="text-xl font-bold" />
            </div>
          ))}
        </CardBody>
      </Card>
      <Card>
        {s.payments.length === 0 ? (
          <EmptyState title={t("money.noPayments")} />
        ) : (
          <ul className="divide-y divide-surface-line">
            {s.payments.map((p, i) => (
              <li key={i} className="flex items-center justify-between px-5 py-3">
                <span>{p.receivedOn}</span>
                <span className="flex items-center gap-2">
                  <Money amountMinor={p.amountMinor} currency={p.currency} className="font-semibold" />
                  <StatusBadge status={p.status} />
                  {p.receiptId ? <PdfDownloadButton path={`/portal/receipts/${p.receiptId}/pdf`} /> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
