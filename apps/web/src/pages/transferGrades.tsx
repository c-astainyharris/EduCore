// RES-11: marks from the student's previous school. Staff with transfer_grades.enter type
// them in; a different approver (correction.approve) approves, and results, cards and the
// transcript pick them up. One person can approve alone only in single-approver mode.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, Trash2 } from "lucide-react";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { t } from "@/words";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Dialog } from "@/components/ui/dialog";
import { Alert, EmptyState, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useSubjects, useYears } from "./setup";

interface TransferRow {
  id: string;
  subject: string;
  scope: "period" | "exam";
  scopeName: string;
  value: number;
  sourceSchool: string;
  status: string;
  selfApproved: boolean;
  createdAt: string;
  mine: boolean;
}

interface Entry {
  subjectId: string;
  scope: "period" | "exam";
  scopeId: string;
  value: string;
}

const blank = (): Entry => ({ subjectId: "", scope: "period", scopeId: "", value: "" });

export function TransferGradesCard({ studentId }: { studentId: string }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [approveId, setApproveId] = useState<string | null>(null);
  const [approveReason, setApproveReason] = useState("");
  const allowed = can("transfer_grades.enter") || can("correction.approve");
  const q = useQuery({
    queryKey: ["transfer-grades", studentId],
    queryFn: () => api.get<{ data: TransferRow[] }>(`/students/${studentId}/transfer-grades`),
    enabled: allowed,
  });
  const decide = useMutation({
    mutationFn: (v: { id: string; reason?: string }) =>
      api.post(`/transfer-grades/${v.id}/approve`, v.reason ? { reason: v.reason } : {}),
    onSuccess: async () => {
      toast("success", t("transfer.approved"));
      setApproveId(null);
      setApproveReason("");
      await qc.invalidateQueries({ queryKey: ["transfer-grades", studentId] });
    },
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  if (!allowed) return null;
  const rows = q.data?.data ?? [];
  return (
    <Card>
      <CardHeader
        title={t("transfer.title")}
        description={t("transfer.help")}
        action={
          can("transfer_grades.enter") ? (
            <Button
              size="sm"
              variant="secondary"
              icon={<Plus className="h-4 w-4" aria-hidden />}
              onClick={() => setOpen(true)}
            >
              {t("transfer.add")}
            </Button>
          ) : null
        }
      />
      {q.isLoading ? (
        <Skeleton className="m-4 h-24" />
      ) : q.error ? (
        <div className="m-4">
          <Alert tone="danger">{isApiError(q.error) ? q.error.message : t("error.INTERNAL")}</Alert>
        </div>
      ) : rows.length === 0 ? (
        <EmptyState title={t("empty.transferGrades")} />
      ) : (
        <ul className="divide-y divide-surface-line">
          {rows.map((r) => (
            <li key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div className="text-sm">
                <p className="font-semibold">
                  {r.subject} · {r.scopeName}
                </p>
                <p className="text-ink-soft">
                  {t("transfer.markOf", { value: r.value })} · {r.sourceSchool}
                  {r.selfApproved ? ` · ${t("transfer.selfApproved")}` : ""}
                </p>
              </div>
              <div className="flex items-center gap-2">
                {r.status === "requested" ? (
                  <Badge variant="warning">{t("status.requested")}</Badge>
                ) : (
                  <StatusBadge status={r.status} />
                )}
                {r.status === "requested" && can("correction.approve") ? (
                  <Button size="sm" onClick={() => setApproveId(r.id)}>
                    {t("action.approve")}
                  </Button>
                ) : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {open ? <AddTransferDialog studentId={studentId} onClose={() => setOpen(false)} /> : null}
      <Dialog
        open={approveId !== null}
        onOpenChange={(o) => !o && setApproveId(null)}
        title={t("transfer.approveTitle")}
        description={t("transfer.approveHelp")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setApproveId(null)}>
              {t("action.cancel")}
            </Button>
            <Button
              loading={decide.isPending}
              onClick={() =>
                approveId && decide.mutate({ id: approveId, reason: approveReason || undefined })
              }
            >
              {t("action.approve")}
            </Button>
          </>
        }
      >
        <Field label={t("form.reason")} hint={t("transfer.approveReasonHint")}>
          {(p) => (
            <Textarea {...p} value={approveReason} onChange={(e) => setApproveReason(e.target.value)} />
          )}
        </Field>
      </Dialog>
    </Card>
  );
}

function AddTransferDialog({ studentId, onClose }: { studentId: string; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const subjects = useSubjects();
  const years = useYears();
  const [sourceSchool, setSourceSchool] = useState("");
  const [entries, setEntries] = useState<Entry[]>([blank()]);
  const current = years.data?.data.find((y) => y.status === "current") ?? years.data?.data[0];
  const scopes = (current?.semesters ?? []).flatMap((sm) => [
    { scope: "exam" as const, id: sm.id, label: `${sm.name} ${t("grades.exam")}` },
    ...sm.periods.map((p) => ({
      scope: "period" as const,
      id: p.id,
      label: `${sm.name} · ${p.name}`,
    })),
  ]);
  const set = (i: number, patch: Partial<Entry>) =>
    setEntries((es) => es.map((e, j) => (j === i ? { ...e, ...patch } : e)));
  const valid =
    sourceSchool.trim().length >= 2 &&
    entries.length > 0 &&
    entries.every(
      (e) => e.subjectId && e.scopeId && e.value !== "" && Number(e.value) >= 0 && Number(e.value) <= 100,
    );
  const m = useMutation({
    mutationFn: () =>
      api.post<{ ids: string[] }>(`/students/${studentId}/transfer-grades`, {
        sourceSchool: sourceSchool.trim(),
        entries: entries.map((e) => ({
          subjectId: e.subjectId,
          scope: e.scope,
          scopeId: e.scopeId,
          value: Number(e.value),
        })),
      }),
    onSuccess: async () => {
      toast("success", t("transfer.sent"));
      await qc.invalidateQueries({ queryKey: ["transfer-grades", studentId] });
      onClose();
    },
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      wide
      title={t("transfer.add")}
      description={t("transfer.addHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button disabled={!valid} loading={m.isPending} onClick={() => m.mutate()}>
            {t("transfer.send")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t("transfer.oldSchool")} required>
          {(p) => (
            <Input
              {...p}
              value={sourceSchool}
              onChange={(e) => setSourceSchool(e.target.value)}
              placeholder={t("transfer.oldSchoolHint")}
            />
          )}
        </Field>
        <div className="space-y-3">
          {entries.map((e, i) => (
            <div key={i} className="grid grid-cols-2 items-end gap-2 sm:grid-cols-[1fr_1fr_1fr_5rem_2rem]">
              <Field label={t("grades.subject")}>
                {(p) => (
                  <Select
                    {...p}
                    value={e.subjectId}
                    onChange={(ev) => set(i, { subjectId: ev.target.value })}
                  >
                    <option value="">{t("form.choose")}</option>
                    {subjects.data?.data
                      .filter((s) => s.kind === "subject")
                      .map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                  </Select>
                )}
              </Field>
              <Field label={t("transfer.when")}>
                {(p) => (
                  <Select
                    {...p}
                    value={e.scopeId}
                    onChange={(ev) => {
                      const sc = scopes.find((x) => x.id === ev.target.value);
                      set(i, { scopeId: ev.target.value, scope: sc?.scope ?? e.scope });
                    }}
                  >
                    <option value="">{t("form.choose")}</option>
                    {scopes.map((sc) => (
                      <option key={sc.id} value={sc.id}>
                        {sc.label}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
              <Field label={t("transfer.mark")}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    min={0}
                    max={100}
                    step="0.5"
                    value={e.value}
                    onChange={(ev) => set(i, { value: ev.target.value })}
                  />
                )}
              </Field>
              <div className="pb-1 text-sm font-semibold text-ink-soft">
                {e.value !== "" ? `${e.value}%` : ""}
              </div>
              <Button
                size="sm"
                variant="ghost"
                icon={<Trash2 className="h-4 w-4" aria-hidden />}
                aria-label={t("transfer.removeRow")}
                disabled={entries.length === 1}
                onClick={() => setEntries((es) => es.filter((_, j) => j !== i))}
              />
            </div>
          ))}
          <Button size="sm" variant="secondary" onClick={() => setEntries((es) => [...es, blank()])}>
            {t("transfer.addRow")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}
