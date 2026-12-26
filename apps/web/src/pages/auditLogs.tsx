import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronLeft, ChevronRight, History } from "lucide-react";
import { t } from "@/words";
import { api } from "@/services/api";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { Field, Input, Select } from "@/components/ui/form";

interface AuditRow {
  id: string;
  at: string;
  actorName: string | null;
  action: string;
  targetType: string;
  targetId: string | null;
  reason: string | null;
  selfApproved: boolean;
}

export function AuditLogsPage() {
  const [page, setPage] = useState(1);
  const [limit, setLimit] = useState(25);
  const [search, setSearch] = useState("");
  const [action, setAction] = useState("");
  const [targetType, setTargetType] = useState("");
  const [targetId, setTargetId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const params = new URLSearchParams({ page: String(page), limit: String(limit) });
  if (search) params.set("q", search);
  if (action) params.set("action", action);
  if (targetType) params.set("targetType", targetType);
  if (targetId) params.set("targetId", targetId);
  if (from) params.set("from", from);
  if (to) params.set("to", to);
  const q = useQuery({
    queryKey: ["audit-logs", page, limit, search, action, targetType, targetId, from, to],
    queryFn: () =>
      api.get<{ data: AuditRow[]; page: number; pages: number; total: number; limit: number }>(
        `/audit-logs?${params.toString()}`,
      ),
  });
  const reset = () => {
    setSearch("");
    setAction("");
    setTargetType("");
    setTargetId("");
    setFrom("");
    setTo("");
    setPage(1);
  };
  const updateFilter = (setter: (value: string) => void) => (value: string) => {
    setter(value);
    setPage(1);
  };

  return (
    <>
      <PageHeader
        title="Audit log"
        help="Review school activity and administrative changes, newest first."
      />
      <Card>
        <CardBody className="space-y-5">
          <div className="flex items-center gap-3 rounded-lg bg-surface-muted p-4">
            <History className="h-5 w-5 shrink-0 text-brand" aria-hidden />
            <p className="text-sm text-ink-soft">
              Audit entries are retained as historical records and cannot be edited here.
            </p>
          </div>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            <Field label="Search">
              {(p) => (
                <Input
                  {...p}
                  value={search}
                  onChange={(e) => updateFilter(setSearch)(e.target.value)}
                  placeholder="Action, module or record"
                />
              )}
            </Field>
            <Field label="Action">
              {(p) => (
                <Input
                  {...p}
                  value={action}
                  onChange={(e) => updateFilter(setAction)(e.target.value)}
                  placeholder="For example auth."
                />
              )}
            </Field>
            <Field label="Module">
              {(p) => (
                <Input
                  {...p}
                  value={targetType}
                  onChange={(e) => updateFilter(setTargetType)(e.target.value)}
                  placeholder="For example invoice"
                />
              )}
            </Field>
            <Field label="Record ID">
              {(p) => (
                <Input
                  {...p}
                  value={targetId}
                  onChange={(e) => updateFilter(setTargetId)(e.target.value)}
                />
              )}
            </Field>
            <Field label="From">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={from}
                  onChange={(e) => updateFilter(setFrom)(e.target.value)}
                />
              )}
            </Field>
            <Field label="To">
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  value={to}
                  onChange={(e) => updateFilter(setTo)(e.target.value)}
                />
              )}
            </Field>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <Button type="button" variant="secondary" size="sm" onClick={reset}>
              Reset filters
            </Button>
            <label className="flex items-center gap-2 text-sm text-ink-soft">
              Records per page
              <Select
                value={String(limit)}
                onChange={(e) => {
                  setLimit(Number(e.target.value));
                  setPage(1);
                }}
                className="h-9 w-20"
              >
                {[10, 25, 50, 100].map((n) => (
                  <option key={n} value={n}>{n}</option>
                ))}
              </Select>
            </label>
          </div>
          {q.isLoading ? (
            <Skeleton className="h-48" />
          ) : q.error ? (
            <ErrorState error={q.error} onRetry={() => void q.refetch()} />
          ) : q.data!.data.length === 0 ? (
            <EmptyState title={t("reports.empty")} />
          ) : (
            <DataTable
              rows={q.data!.data}
              rowKey={(row) => row.id}
              mobileTitle={(row) => row.action}
              columns={[
                {
                  key: "when",
                  header: t("reports.colWhen"),
                  cell: (row) => (
                    <span className="whitespace-nowrap tabular-nums">
                      {new Date(row.at).toLocaleString()}
                    </span>
                  ),
                },
                { key: "actor", header: "User", cell: (row) => row.actorName ?? "System" },
                {
                  key: "action",
                  header: t("reports.colAction"),
                  cell: (row) => <span className="break-all font-mono text-xs">{row.action}</span>,
                },
                {
                  key: "on",
                  header: t("reports.colOn"),
                  cell: (row) => (
                    <span className="break-all">
                      {row.targetType}{row.targetId ? ` · ${row.targetId}` : ""}
                    </span>
                  ),
                },
                {
                  key: "reason",
                  header: "Details",
                  cell: (row) => (
                    <span className="break-words">
                      {row.reason ?? (row.selfApproved ? <Badge variant="warning">{t("reports.selfApproved")}</Badge> : "—")}
                    </span>
                  ),
                },
              ]}
            />
          )}
          {q.data ? (
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-surface-line pt-4">
              <p className="text-sm text-ink-soft">
                {q.data.total} matching records · Page {q.data.page} of {q.data.pages}
              </p>
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={q.data.page <= 1}
                  onClick={() => setPage((current) => Math.max(1, current - 1))}
                  icon={<ChevronLeft className="h-4 w-4" aria-hidden />}
                >
                  Previous
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  disabled={q.data.page >= q.data.pages}
                  onClick={() => setPage((current) => current + 1)}
                >
                  Next <ChevronRight className="h-4 w-4" aria-hidden />
                </Button>
              </div>
            </div>
          ) : null}
        </CardBody>
      </Card>
    </>
  );
}
