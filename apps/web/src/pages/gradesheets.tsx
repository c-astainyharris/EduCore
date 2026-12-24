import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, Plus, Save, Send, Undo2, CheckCircle2 } from "lucide-react";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { Dialog, ConfirmDialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useLevels, useSubjects, useYears } from "./setup";

interface SheetRow {
  id: string;
  type: string;
  status: string;
  subject?: string;
  period: string | null;
  classLabel: string;
  teacher?: string;
  returnReason: string | null;
  updatedAt: string;
}

export function GradesheetsPage() {
  const navigate = useNavigate();
  const { can } = useSession();
  const [status, setStatus] = useState("");
  const [open, setOpen] = useState(false);
  const q = useQuery({
    queryKey: ["gradesheets", status],
    queryFn: () => api.get<{ data: SheetRow[] }>(`/gradesheets${status ? `?status=${status}` : ""}`),
  });
  return (
    <>
      <PageHeader
        title={t("nav.gradesheets")}
        help={t("help.gradesheets")}
        action={
          can("grades.enter") ? (
            <Button icon={<Plus className="h-5 w-5" aria-hidden />} onClick={() => setOpen(true)}>
              {t("grades.new")}
            </Button>
          ) : null
        }
      />
      <Card>
        <div className="flex flex-wrap gap-2 border-b border-surface-line p-4">
          {["", "draft", "submitted", "returned", "released"].map((s) => (
            <Button
              key={s || "all"}
              size="sm"
              variant={status === s ? "primary" : "secondary"}
              onClick={() => setStatus(s)}
            >
              {s ? t(`status.${s}` as "status.draft") : t("grades.all")}
            </Button>
          ))}
        </div>
        {q.isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data!.data.length === 0 ? (
          <EmptyState title={t("empty.gradesheets")} />
        ) : (
          <DataTable
            rows={q.data!.data}
            rowKey={(r) => r.id}
            onRowClick={(r) => navigate(`/gradesheets/${r.id}`)}
            mobileTitle={(r) => `${r.subject} · ${r.classLabel}`}
            columns={[
              {
                key: "subject",
                header: t("grades.subject"),
                cell: (r) => <span className="font-semibold">{r.subject}</span>,
                hideOnMobile: true,
              },
              { key: "class", header: t("form.class"), cell: (r) => r.classLabel, hideOnMobile: true },
              {
                key: "period",
                header: t("grades.period"),
                cell: (r) => r.period ?? (r.type === "exam" ? t("grades.exam") : "—"),
              },
              { key: "teacher", header: t("grades.teacher"), cell: (r) => r.teacher ?? "—" },
              { key: "status", header: t("status.label"), cell: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
        )}
      </Card>
      <NewGradesheetDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

function NewGradesheetDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const navigate = useNavigate();
  const levels = useLevels();
  const subjects = useSubjects();
  const years = useYears();
  const [sectionId, setSectionId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const [periodId, setPeriodId] = useState("");
  const current = years.data?.data.find((y) => y.status === "current");
  const level = levels.data?.data.find((l) =>
    l.classes.some((c) => c.sections.some((s) => s.id === sectionId)),
  );
  const isRating = level?.gradingKind === "rating";
  const m = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>("/gradesheets", {
        sectionId,
        subjectId,
        type: isRating ? "rating" : "period",
        periodId,
      }),
    onSuccess: (r) => navigate(`/gradesheets/${r.id}`),
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("grades.new")}
      description={t("grades.newHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("action.cancel")}
          </Button>
          <Button
            loading={m.isPending}
            disabled={!sectionId || !subjectId || !periodId}
            onClick={() => m.mutate()}
          >
            {t("action.next")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {m.error ? (
          <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
        ) : null}
        <Field label={t("form.class")} required>
          {(p) => (
            <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              <option value="">{t("form.choose")}</option>
              {levels.data?.data.map((l) => (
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
        <Field label={t("grades.subject")} required>
          {(p) => (
            <Select {...p} value={subjectId} onChange={(e) => setSubjectId(e.target.value)}>
              <option value="">{t("form.choose")}</option>
              {subjects.data?.data
                .filter((s) => (isRating ? s.kind === "rating" : s.kind !== "rating"))
                .map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
        <Field label={t("grades.period")} required>
          {(p) => (
            <Select {...p} value={periodId} onChange={(e) => setPeriodId(e.target.value)}>
              <option value="">{t("form.choose")}</option>
              {current?.semesters
                .flatMap((s) => s.periods)
                .map((pp) => (
                  <option key={pp.id} value={pp.id} disabled={pp.locked}>
                    {pp.name}
                  </option>
                ))}
            </Select>
          )}
        </Field>
      </div>
    </Dialog>
  );
}

interface Sheet {
  title: { subject: string; classLabel: string; period: string | null };
  id: string;
  type: string;
  status: string;
  version: number;
  returnReason: string | null;
  schemeKind: string;
  ratingScale: { code: string; label: string }[];
  ratingItems: { key: string; label: string }[];
  ratings: { studentId: string; itemKey: string; ratingCode: string | null; notAssessed: boolean }[];
  categories: { code: string; label?: string; weight?: number }[];
  assessments: { id: string; category: string; title: string; maxScore: number; givenOn: string | null }[];
  students: { id: string; name: string; admissionNumber: string }[];
  cells: {
    assessmentId: string;
    studentId: string;
    score: number | null;
    flag: "absent" | "excused" | null;
  }[];
  history: { action: string; at: string; reason: string | null }[];
  canEdit: boolean;
  canRelease: boolean;
}

interface PendingCorrection {
  id: string;
  reason: string;
  changes: { cells?: unknown[]; ratings?: unknown[] };
  createdAt: string;
  mine: boolean;
}

const key = (a: string, s: string) => `${a}:${s}`;
/** "A" = absent, "E" = excused, a number = the score, empty = not entered. */
function parseCell(v: string): { score: number | null; flag: "absent" | "excused" | null } | "empty" | "bad" {
  const x = v.trim().toUpperCase();
  if (!x) return "empty";
  if (x === "A") return { score: null, flag: "absent" };
  if (x === "E") return { score: null, flag: "excused" };
  const n = Number(x);
  return Number.isFinite(n) && n >= 0 ? { score: Math.round(n * 100) / 100, flag: null } : "bad";
}
const showCell = (c?: Sheet["cells"][number]) =>
  !c ? "" : c.flag === "absent" ? "A" : c.flag === "excused" ? "E" : c.score === null ? "" : String(c.score);

export function GradesheetPage() {
  const { id = "" } = useParams();
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["gradesheet", id], queryFn: () => api.get<Sheet>(`/gradesheets/${id}`) });
  const [values, setValues] = useState<Record<string, string>>({});
  const [ratingValues, setRatingValues] = useState<Record<string, string>>({});
  const [dirty, setDirty] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addOpen, setAddOpen] = useState(false);
  const [confirm, setConfirm] = useState<"submit" | "release" | null>(null);
  const [returnOpen, setReturnOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [correcting, setCorrecting] = useState(false);
  const [corrReason, setCorrReason] = useState("");
  const [rejectId, setRejectId] = useState<string | null>(null);
  const [rejectReason, setRejectReason] = useState("");

  const rkey = (studentId: string, itemKey: string) => `${studentId}:${itemKey}`;

  useEffect(() => {
    if (!q.data) return;
    const v: Record<string, string> = {};
    for (const c of q.data.cells) v[key(c.assessmentId, c.studentId)] = showCell(c);
    setValues(v);
    const rv: Record<string, string> = {};
    for (const r of q.data.ratings)
      rv[rkey(r.studentId, r.itemKey)] = r.notAssessed ? "__na" : (r.ratingCode ?? "");
    setRatingValues(rv);
    setDirty(false);
    setCorrecting(false);
    setCorrReason("");
  }, [q.data]);

  const bad = useMemo(() => {
    const out = new Set<string>();
    for (const a of q.data?.assessments ?? [])
      for (const s of q.data?.students ?? []) {
        const p = parseCell(values[key(a.id, s.id)] ?? "");
        if (p === "bad" || (typeof p === "object" && p.score !== null && p.score > a.maxScore))
          out.add(key(a.id, s.id));
      }
    return out;
  }, [values, q.data]);

  const refresh = () => qc.invalidateQueries({ queryKey: ["gradesheet", id] });
  const onFail = (e: unknown) => setError(isApiError(e) ? e.message : t("error.INTERNAL"));

  const save = useMutation({
    mutationFn: async () => {
      const s = q.data!;
      if (s.type === "rating") {
        const cells: {
          studentId: string;
          itemKey: string;
          ratingCode?: string | null;
          notAssessed?: boolean;
        }[] = [];
        for (const it of s.ratingItems)
          for (const st of s.students) {
            const v = ratingValues[rkey(st.id, it.key)] ?? "";
            if (!v) continue;
            cells.push(
              v === "__na"
                ? { studentId: st.id, itemKey: it.key, notAssessed: true }
                : { studentId: st.id, itemKey: it.key, ratingCode: v },
            );
          }
        return api.put<{ version: number }>(`/gradesheets/${id}/ratings`, {
          version: s.version,
          cells,
        });
      }
      const cells: {
        assessmentId: string;
        studentId: string;
        score: number | null;
        flag: "absent" | "excused" | null;
      }[] = [];
      for (const a of s.assessments)
        for (const st of s.students) {
          const p = parseCell(values[key(a.id, st.id)] ?? "");
          if (typeof p === "object") cells.push({ assessmentId: a.id, studentId: st.id, ...p });
        }
      return api.put<{ version: number }>(`/gradesheets/${id}/scores`, { version: s.version, cells });
    },
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      setError(null);
      await refresh();
    },
    onError: onFail,
  });
  const act = useMutation({
    mutationFn: (a: "submit" | "release" | "return") =>
      api.post(`/gradesheets/${id}/${a}`, a === "return" ? { reason } : {}),
    onSuccess: async (_r, a) => {
      toast(
        "success",
        t(
          a === "submit" ? "grades.sentToPrincipal" : a === "release" ? "grades.released" : "grades.sentBack",
        ),
      );
      setConfirm(null);
      setReturnOpen(false);
      setReason("");
      setError(null);
      await qc.invalidateQueries({ queryKey: ["gradesheets"] });
      await refresh();
    },
    onError: onFail,
  });

  // RES-06: corrections to a released sheet. The teacher asks; another approver decides.
  const released = q.data?.status === "released";
  const pending = useQuery({
    queryKey: ["sheet-corrections", id],
    queryFn: () => api.get<{ data: PendingCorrection[] }>(`/gradesheets/${id}/corrections`),
    enabled: !!released && can("correction.approve"),
  });
  const requestCorrection = useMutation({
    mutationFn: () => {
      const s = q.data!;
      const body: { reason: string; cells?: unknown[]; ratings?: unknown[] } = {
        reason: corrReason,
      };
      if (s.type === "rating") {
        const ratings: { studentId: string; itemKey: string; ratingCode?: string; notAssessed?: boolean }[] =
          [];
        for (const it of s.ratingItems)
          for (const st of s.students) {
            const orig = s.ratings.find((r) => r.studentId === st.id && r.itemKey === it.key);
            const was = orig ? (orig.notAssessed ? "__na" : (orig.ratingCode ?? "")) : "";
            const now = ratingValues[rkey(st.id, it.key)] ?? "";
            if (now === was) continue;
            ratings.push(
              now === "__na" || !now
                ? { studentId: st.id, itemKey: it.key, notAssessed: true }
                : { studentId: st.id, itemKey: it.key, ratingCode: now },
            );
          }
        if (ratings.length) body.ratings = ratings;
      } else {
        const cells: {
          assessmentId: string;
          studentId: string;
          score: number | null;
          flag: "absent" | "excused" | null;
        }[] = [];
        for (const a of s.assessments)
          for (const st of s.students) {
            const orig = s.cells.find((c) => c.assessmentId === a.id && c.studentId === st.id);
            const p = parseCell(values[key(a.id, st.id)] ?? "");
            const next = p === "empty" || p === "bad" ? { score: null, flag: null } : p;
            const wasScore = orig?.score ?? null;
            const wasFlag = orig?.flag ?? null;
            if (next.score === wasScore && next.flag === wasFlag) continue;
            cells.push({ assessmentId: a.id, studentId: st.id, ...next });
          }
        if (cells.length) body.cells = cells;
      }
      return api.post(`/gradesheets/${id}/corrections`, body);
    },
    onSuccess: async () => {
      toast("success", t("grades.correctionSent"));
      setCorrecting(false);
      setCorrReason("");
      setError(null);
      await refresh();
    },
    onError: onFail,
  });
  const decide = useMutation({
    mutationFn: (v: { id: string; decision: "approve" | "reject"; reason?: string }) =>
      api.post(`/corrections/${v.id}/${v.decision}`, v.decision === "reject" ? { reason: v.reason } : {}),
    onSuccess: async (_r, v) => {
      toast(
        "success",
        t(v.decision === "approve" ? "grades.correctionApproved" : "grades.correctionRejected"),
      );
      setRejectId(null);
      setRejectReason("");
      await qc.invalidateQueries({ queryKey: ["sheet-corrections", id] });
      await qc.invalidateQueries({ queryKey: ["gradesheets"] });
      await refresh();
    },
    onError: onFail,
  });

  const back = (
    <Link
      to="/gradesheets"
      className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-action hover:underline"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("nav.gradesheets")}
    </Link>
  );
  if (q.isLoading)
    return (
      <>
        <PageHeader title={<Skeleton className="h-8 w-64" />} back={back} />
        <Skeleton className="h-80" />
      </>
    );
  if (q.error)
    return (
      <>
        <PageHeader title={t("nav.gradesheets")} back={back} />
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </>
    );
  const s = q.data!;
  const isRatingSheet = s.type === "rating";
  const editable = s.canEdit || correcting;
  const canAskCorrection = s.status === "released" && can("correction.request");

  return (
    <>
      <PageHeader
        back={back}
        title={`${s.title.subject} · ${s.title.classLabel}${s.title.period ? ` · ${s.title.period}` : ""}`}
        help={t("help.gradesheets")}
        action={
          <>
            <StatusBadge status={s.status} />
            {s.canEdit && !isRatingSheet ? (
              <Button
                variant="secondary"
                icon={<Plus className="h-4 w-4" aria-hidden />}
                onClick={() => setAddOpen(true)}
              >
                {t("action.addTest")}
              </Button>
            ) : null}
            {s.canEdit ? (
              <Button
                variant="secondary"
                icon={<Save className="h-4 w-4" aria-hidden />}
                disabled={!dirty || bad.size > 0}
                loading={save.isPending}
                onClick={() => save.mutate()}
              >
                {t("action.save")}
              </Button>
            ) : null}
            {s.canEdit ? (
              <Button
                icon={<Send className="h-4 w-4" aria-hidden />}
                disabled={dirty}
                onClick={() => setConfirm("submit")}
              >
                {t("action.sendToPrincipal")}
              </Button>
            ) : null}
            {s.canRelease ? (
              <Button
                variant="secondary"
                icon={<Undo2 className="h-4 w-4" aria-hidden />}
                onClick={() => setReturnOpen(true)}
              >
                {t("action.sendBack")}
              </Button>
            ) : null}
            {s.canRelease ? (
              <Button
                variant="success"
                icon={<CheckCircle2 className="h-4 w-4" aria-hidden />}
                onClick={() => setConfirm("release")}
              >
                {t("action.releaseGrades")}
              </Button>
            ) : null}
            {correcting ? (
              <>
                <Button
                  variant="secondary"
                  onClick={() => {
                    setCorrecting(false);
                    void refresh();
                  }}
                >
                  {t("action.cancel")}
                </Button>
                <Button
                  icon={<Send className="h-4 w-4" aria-hidden />}
                  disabled={corrReason.trim().length < 10}
                  loading={requestCorrection.isPending}
                  onClick={() => requestCorrection.mutate()}
                >
                  {t("grades.sendCorrection")}
                </Button>
              </>
            ) : canAskCorrection ? (
              <Button variant="secondary" onClick={() => setCorrecting(true)}>
                {t("grades.requestCorrection")}
              </Button>
            ) : null}
          </>
        }
      />
      {s.status === "returned" && s.returnReason ? (
        <div className="mb-4">
          <Alert tone="warning" title={t("grades.returnedTitle")}>
            {s.returnReason}
          </Alert>
        </div>
      ) : null}
      {error ? (
        <div className="mb-4">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      {correcting ? (
        <Card className="mb-4">
          <CardBody>
            <Field label={t("form.reason")} hint={t("grades.correctionReasonHint")} required>
              {(p) => <Textarea {...p} value={corrReason} onChange={(e) => setCorrReason(e.target.value)} />}
            </Field>
          </CardBody>
        </Card>
      ) : null}
      {s.canEdit || correcting ? (
        <p className="mb-3 text-sm text-ink-soft">
          {correcting ? t("grades.correctionHelp") : t("grades.cellHelp")}
        </p>
      ) : null}
      <Card className="overflow-hidden">
        {isRatingSheet ? (
          <RatingGrid
            sheet={s}
            values={ratingValues}
            setValues={setRatingValues}
            rkey={rkey}
            editable={editable}
            onChange={() => setDirty(true)}
          />
        ) : s.assessments.length === 0 ? (
          <EmptyState
            title={t("empty.tests")}
            action={
              s.canEdit ? <Button onClick={() => setAddOpen(true)}>{t("action.addTest")}</Button> : null
            }
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="table-head">
                <tr>
                  <th scope="col" className="sticky left-0 z-10 bg-surface-muted px-4 py-3">
                    {t("students.name")}
                  </th>
                  {s.assessments.map((a) => (
                    <th key={a.id} scope="col" className="px-3 py-3 text-center">
                      <div>{a.title}</div>
                      <div className="font-normal normal-case text-ink-faint">
                        {a.category} · /{a.maxScore}
                      </div>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y divide-surface-line">
                {s.students.map((st) => (
                  <tr key={st.id}>
                    <th
                      scope="row"
                      className="sticky left-0 z-10 whitespace-nowrap bg-white px-4 py-2 text-left font-semibold"
                    >
                      {st.name}
                    </th>
                    {s.assessments.map((a) => {
                      const k = key(a.id, st.id);
                      return (
                        <td key={a.id} className="px-2 py-1.5 text-center">
                          <input
                            aria-label={`${st.name} – ${a.title}`}
                            className={`h-10 w-20 rounded-md border text-center tabular-nums ${bad.has(k) ? "border-danger bg-danger-soft" : "border-surface-strong"} disabled:bg-surface-muted`}
                            value={values[k] ?? ""}
                            disabled={!editable}
                            inputMode="decimal"
                            onChange={(e) => {
                              setValues((v) => ({ ...v, [k]: e.target.value }));
                              setDirty(true);
                            }}
                          />
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {s.history.length ? (
        <Card className="mt-5">
          <CardHeader title={t("grades.history")} />
          <CardBody>
            <ol className="space-y-2 text-sm">
              {s.history.map((h, i) => (
                <li key={i} className="flex flex-wrap gap-2">
                  <StatusBadge status={h.action} />
                  <span className="text-ink-soft">{new Date(h.at).toLocaleString()}</span>
                  {h.reason ? <span>— {h.reason}</span> : null}
                </li>
              ))}
            </ol>
          </CardBody>
        </Card>
      ) : null}
      {released && can("correction.approve") && (pending.data?.data.length ?? 0) > 0 ? (
        <Card className="mt-5">
          <CardHeader title={t("grades.pendingCorrections")} />
          <CardBody className="space-y-3">
            {pending.data!.data.map((c) => {
              const n = (c.changes.cells?.length ?? 0) + (c.changes.ratings?.length ?? 0);
              return (
                <div
                  key={c.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-surface-line p-3"
                >
                  <div className="text-sm">
                    <p className="font-semibold">{c.reason}</p>
                    <p className="text-ink-soft">
                      {t("grades.correctionChanges", { n })}
                      {c.mine ? ` · ${t("grades.ownRequest")}` : ""}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <Button size="sm" variant="secondary" onClick={() => setRejectId(c.id)}>
                      {t("action.reject")}
                    </Button>
                    <Button
                      size="sm"
                      loading={decide.isPending}
                      onClick={() => decide.mutate({ id: c.id, decision: "approve" })}
                    >
                      {t("action.approve")}
                    </Button>
                  </div>
                </div>
              );
            })}
          </CardBody>
        </Card>
      ) : null}
      <AddTestDialog open={addOpen} onOpenChange={setAddOpen} sheet={s} onDone={() => void refresh()} />
      <Dialog
        open={rejectId !== null}
        onOpenChange={(o) => !o && setRejectId(null)}
        title={t("action.reject")}
        description={t("grades.rejectHelp")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setRejectId(null)}>
              {t("action.cancel")}
            </Button>
            <Button
              disabled={rejectReason.trim().length < 10}
              loading={decide.isPending}
              onClick={() =>
                rejectId && decide.mutate({ id: rejectId, decision: "reject", reason: rejectReason })
              }
            >
              {t("action.reject")}
            </Button>
          </>
        }
      >
        <Field label={t("form.reason")} hint={t("form.reasonHint")} required>
          {(p) => <Textarea {...p} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} />}
        </Field>
      </Dialog>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        message={confirm === "release" ? t("grades.releaseConfirm") : t("grades.sendConfirm")}
        confirmLabel={confirm === "release" ? t("action.releaseGrades") : t("action.sendToPrincipal")}
        tone={confirm === "release" ? "success" : "primary"}
        loading={act.isPending}
        onConfirm={() => confirm && act.mutate(confirm)}
      />
      <Dialog
        open={returnOpen}
        onOpenChange={setReturnOpen}
        title={t("action.sendBack")}
        description={t("grades.sendBackHelp")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setReturnOpen(false)}>
              {t("action.cancel")}
            </Button>
            <Button
              disabled={reason.trim().length < 10}
              loading={act.isPending}
              onClick={() => act.mutate("return")}
            >
              {t("action.sendBack")}
            </Button>
          </>
        }
      >
        <Field label={t("form.reason")} hint={t("form.reasonHint")} required>
          {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </Dialog>
    </>
  );
}

function AddTestDialog({
  open,
  onOpenChange,
  sheet,
  onDone,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  sheet: Sheet;
  onDone: () => void;
}) {
  const [category, setCategory] = useState(sheet.categories[0]?.code ?? "test");
  const [title, setTitle] = useState("");
  const [maxScore, setMaxScore] = useState("100");
  const m = useMutation({
    mutationFn: () =>
      api.post(`/gradesheets/${sheet.id}/assessments`, { category, title, maxScore: Number(maxScore) }),
    onSuccess: () => {
      setTitle("");
      onOpenChange(false);
      onDone();
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("action.addTest")}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("action.cancel")}
          </Button>
          <Button
            loading={m.isPending}
            disabled={!title.trim() || !(Number(maxScore) > 0)}
            onClick={() => m.mutate()}
          >
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {m.error ? (
          <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
        ) : null}
        {sheet.categories.length ? (
          <Field label={t("grades.kind")} required>
            {(p) => (
              <Select {...p} value={category} onChange={(e) => setCategory(e.target.value)}>
                {sheet.categories.map((c) => (
                  <option key={c.code} value={c.code}>
                    {c.label ?? c.code}
                    {c.weight ? ` (${c.weight}%)` : ""}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
        <Field label={t("grades.testName")} required>
          {(p) => (
            <Input
              {...p}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={t("grades.testNameHint")}
            />
          )}
        </Field>
        <Field label={t("grades.maxScore")} required>
          {(p) => (
            <Input
              {...p}
              type="number"
              min={1}
              value={maxScore}
              onChange={(e) => setMaxScore(e.target.value)}
            />
          )}
        </Field>
      </div>
    </Dialog>
  );
}

/** RES-10: Nursery and Kindergarten ratings — one select per skill item, words from the scale. */
function RatingGrid({
  sheet: s,
  values,
  setValues,
  rkey,
  editable,
  onChange,
}: {
  sheet: Sheet;
  values: Record<string, string>;
  setValues: (fn: (v: Record<string, string>) => Record<string, string>) => void;
  rkey: (studentId: string, itemKey: string) => string;
  editable: boolean;
  onChange: () => void;
}) {
  if (s.ratingItems.length === 0) return <EmptyState title={t("grades.noRatingItems")} />;
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="table-head">
          <tr>
            <th scope="col" className="sticky left-0 z-10 bg-surface-muted px-4 py-3">
              {t("students.name")}
            </th>
            {s.ratingItems.map((it) => (
              <th key={it.key} scope="col" className="px-3 py-3 text-center">
                {it.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="divide-y divide-surface-line">
          {s.students.map((st) => (
            <tr key={st.id}>
              <th
                scope="row"
                className="sticky left-0 z-10 whitespace-nowrap bg-white px-4 py-2 text-left font-semibold"
              >
                {st.name}
              </th>
              {s.ratingItems.map((it) => {
                const k = rkey(st.id, it.key);
                return (
                  <td key={it.key} className="px-2 py-1.5 text-center">
                    <Select
                      aria-label={`${st.name} – ${it.label}`}
                      className="mx-auto h-10 w-32"
                      value={values[k] ?? ""}
                      disabled={!editable}
                      onChange={(e) => {
                        setValues((v) => ({ ...v, [k]: e.target.value }));
                        onChange();
                      }}
                    >
                      <option value="">{t("form.choose")}</option>
                      {s.ratingScale.map((w) => (
                        <option key={w.code} value={w.code}>
                          {w.label}
                        </option>
                      ))}
                      <option value="__na">{t("grades.notAssessed")}</option>
                    </Select>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
