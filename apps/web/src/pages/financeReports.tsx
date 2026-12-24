// Finance reports: arrears ageing, collections by day/method/currency, day-close history
// (FIN-14, FIN-15, 13.3).
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Currency } from "@educore/shared";
import { t } from "@/words";
import { api } from "@/services/api";
import { PageHeader } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { DataTable } from "@/components/ui/table";
import { Field, Input } from "@/components/ui/form";
import { Money } from "@/components/ui/money";
import { methodWord } from "./fees";

interface ArrearsRow {
  classId: string | null;
  className: string | null;
  currency: Currency;
  students: number;
  bills: number;
  notYetDueMinor: number;
  days31to60Minor: number;
  days61to90Minor: number;
  over90Minor: number;
  totalMinor: number;
}

interface CollectionRow {
  date: string;
  method: string;
  currency: Currency;
  count: number;
  totalMinor: number;
}

interface DayClose {
  id: string;
  date: string;
  recorderName: string;
  note: string | null;
  closedAt: string;
  lines: {
    lineKind: string;
    currency: Currency;
    method: string;
    expectedMinor: number;
    countedMinor: number | null;
    differenceMinor: number | null;
  }[];
}

export function FinanceReportsPage() {
  return (
    <>
      <PageHeader title={t("nav.financeReports")} help={t("help.financeReports")} />
      <div className="space-y-5">
        <ArrearsCard />
        <CollectionsCard />
        <DayClosesCard />
      </div>
    </>
  );
}

function ArrearsCard() {
  const q = useQuery({
    queryKey: ["finance-arrears"],
    queryFn: () => api.get<{ asOf: string; data: ArrearsRow[] }>("/finance/arrears"),
  });
  return (
    <Card>
      <CardHeader title={t("arrears.title")} description={t("arrears.help")} />
      <CardBody>
        {q.isLoading ? (
          <Skeleton className="h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data!.data.length === 0 ? (
          <EmptyState title={t("arrears.empty")} />
        ) : (
          <DataTable
            rows={q.data!.data}
            rowKey={(r) => `${r.classId ?? "none"}-${r.currency}`}
            mobileTitle={(r) => r.className ?? t("arrears.noClass")}
            columns={[
              {
                key: "cls",
                header: t("arrears.class"),
                cell: (r) => r.className ?? <span className="text-ink-soft">{t("arrears.noClass")}</span>,
              },
              { key: "cur", header: t("collections.currency"), cell: (r) => r.currency, hideOnMobile: true },
              {
                key: "stu",
                header: t("arrears.students"),
                cell: (r) => r.students,
                className: "text-right",
                hideOnMobile: true,
              },
              {
                key: "b0",
                header: t("arrears.bucket0_30"),
                cell: (r) => <Money amountMinor={r.notYetDueMinor} currency={r.currency} />,
                className: "text-right",
              },
              {
                key: "b1",
                header: t("arrears.bucket31_60"),
                cell: (r) => <Money amountMinor={r.days31to60Minor} currency={r.currency} />,
                className: "text-right",
              },
              {
                key: "b2",
                header: t("arrears.bucket61_90"),
                cell: (r) => <Money amountMinor={r.days61to90Minor} currency={r.currency} />,
                className: "text-right",
              },
              {
                key: "b3",
                header: t("arrears.bucket90"),
                cell: (r) => <Money amountMinor={r.over90Minor} currency={r.currency} />,
                className: "text-right",
              },
              {
                key: "tot",
                header: t("arrears.total"),
                cell: (r) => (
                  <Money amountMinor={r.totalMinor} currency={r.currency} className="font-semibold" />
                ),
                className: "text-right",
              },
            ]}
          />
        )}
      </CardBody>
    </Card>
  );
}

function CollectionsCard() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const params = new URLSearchParams();
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const q = useQuery({
    queryKey: ["finance-collections", from, to],
    queryFn: () =>
      api.get<{ from: string; to: string; data: CollectionRow[] }>(
        `/finance/collections${params.size ? `?${params}` : ""}`,
      ),
  });
  return (
    <Card>
      <CardHeader title={t("collections.title")} description={t("collections.help")} />
      <CardBody className="space-y-4">
        <div className="grid max-w-md grid-cols-2 gap-3">
          <Field label={t("collections.from")}>
            {(p) => <Input {...p} type="date" value={from} onChange={(e) => setFrom(e.target.value)} />}
          </Field>
          <Field label={t("collections.to")}>
            {(p) => <Input {...p} type="date" value={to} onChange={(e) => setTo(e.target.value)} />}
          </Field>
        </div>
        {q.isLoading ? (
          <Skeleton className="h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data!.data.length === 0 ? (
          <EmptyState title={t("collections.empty")} />
        ) : (
          <DataTable
            rows={q.data!.data}
            rowKey={(r) => `${r.date}-${r.method}-${r.currency}`}
            mobileTitle={(r) => `${r.date} · ${methodWord(r.method)}`}
            columns={[
              { key: "date", header: t("collections.date"), cell: (r) => r.date },
              { key: "how", header: t("collections.method"), cell: (r) => methodWord(r.method) },
              { key: "cur", header: t("collections.currency"), cell: (r) => r.currency },
              {
                key: "n",
                header: t("collections.count"),
                cell: (r) => r.count,
                className: "text-right",
                hideOnMobile: true,
              },
              {
                key: "tot",
                header: t("collections.total"),
                cell: (r) => (
                  <Money amountMinor={r.totalMinor} currency={r.currency} className="font-semibold" />
                ),
                className: "text-right",
              },
            ]}
          />
        )}
      </CardBody>
    </Card>
  );
}

function DayClosesCard() {
  const q = useQuery({
    queryKey: ["day-closes"],
    queryFn: () => api.get<{ data: DayClose[] }>("/day-closes"),
  });
  return (
    <Card>
      <CardHeader title={t("dayclose.title")} description={t("dayclose.help")} />
      <CardBody>
        {q.isLoading ? (
          <Skeleton className="h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data!.data.length === 0 ? (
          <EmptyState title={t("dayclose.empty")} />
        ) : (
          <ul className="divide-y divide-surface-line">
            {q.data!.data.map((c) => (
              <li key={c.id} className="px-1 py-3">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <span className="font-semibold">
                    {c.date} · {c.recorderName}
                  </span>
                  {c.note ? <span className="text-sm text-ink-soft">{c.note}</span> : null}
                </div>
                {c.lines.length ? (
                  <ul className="mt-2 grid gap-1 text-sm">
                    {c.lines.map((l, i) => (
                      <li key={i} className="flex flex-wrap items-center gap-3">
                        <span className="text-ink-soft">
                          {l.currency} · {methodWord(l.method)}
                        </span>
                        <span>
                          {t("dayclose.expected")}:{" "}
                          <Money amountMinor={l.expectedMinor} currency={l.currency} />
                        </span>
                        <span>
                          {t("dayclose.counted")}:{" "}
                          {l.countedMinor === null ? (
                            "—"
                          ) : (
                            <Money amountMinor={l.countedMinor} currency={l.currency} />
                          )}
                        </span>
                        {l.differenceMinor !== null && l.differenceMinor !== 0 ? (
                          <span className="font-semibold text-danger-ink">
                            {t("dayclose.difference")}:{" "}
                            <Money amountMinor={l.differenceMinor} currency={l.currency} />
                          </span>
                        ) : null}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-1 text-sm text-ink-faint">{t("dayclose.empty")}</p>
                )}
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
