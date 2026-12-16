// A new school year (SCH-02) and the year start (STU-14; D64): add next year's dates, check where
// each class goes, move the students in batches, then make the new year current on purpose.
import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Play, Plus, Trash2 } from "lucide-react";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useYears, type Year } from "./setup";

const day = (v: string | null | undefined) => (v ? String(v).slice(0, 10) : "");
/** Same weekday a year later (52 weeks), so terms still start on a Monday. */
const plus52 = (iso: string) =>
  iso ? new Date(Date.parse(`${iso}T00:00:00Z`) + 364 * 86_400_000).toISOString().slice(0, 10) : "";
/** Same date a year later, for fixed holidays like 25 December. */
const plusYear = (iso: string) => `${Number(iso.slice(0, 4)) + 1}${iso.slice(4)}`;
const errorText = (e: unknown) =>
  isApiError(e) ? (Object.values(e.fields ?? {})[0] ?? e.message) : t("error.INTERNAL");

interface DraftYear {
  name: string;
  startsOn: string;
  endsOn: string;
  semesters: {
    name: string;
    startsOn: string;
    endsOn: string;
    examStartsOn: string;
    examEndsOn: string;
    periods: { name: string; startsOn: string; endsOn: string }[];
  }[];
  daysOff: { date: string; label: string }[];
}

/** Next year's draft, copied from this year: terms move 52 weeks, fixed holidays one year. */
function draftFrom(y: Year & { daysOff?: { date: string; label: string }[] }): DraftYear {
  const [a, b] = y.name.split("/").map(Number);
  return {
    name: a && b ? `${a + 1}/${b + 1}` : "",
    startsOn: plus52(day(y.startsOn)),
    endsOn: plus52(day(y.endsOn)),
    semesters: y.semesters.map((s) => {
      const ex = s as typeof s & { examStartsOn?: string | null; examEndsOn?: string | null };
      return {
        name: s.name,
        startsOn: plus52(day(s.startsOn)),
        endsOn: plus52(day(s.endsOn)),
        examStartsOn: plus52(day(ex.examStartsOn)),
        examEndsOn: plus52(day(ex.examEndsOn)),
        periods: s.periods.map((p) => ({
          name: p.name,
          startsOn: plus52(day(p.startsOn)),
          endsOn: plus52(day(p.endsOn)),
        })),
      };
    }),
    daysOff: (y.daysOff ?? []).map((d) => ({ date: plusYear(d.date), label: d.label })),
  };
}

export function AddYearButton() {
  const years = useYears();
  const [draft, setDraft] = useState<DraftYear | null>(null);
  const latest = years.data?.data[0];
  return (
    <>
      <Button
        icon={<CalendarPlus className="h-5 w-5" aria-hidden />}
        disabled={!latest}
        onClick={() => latest && setDraft(draftFrom(latest))}
      >
        {t("newYear.add")}
      </Button>
      {draft ? <AddYearDialog initial={draft} onClose={() => setDraft(null)} /> : null}
    </>
  );
}

function AddYearDialog({ initial, onClose }: { initial: DraftYear; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [y, setY] = useState(initial);
  const save = useMutation({
    mutationFn: () =>
      api.post("/academic-years", {
        ...y,
        semesters: y.semesters.map((s) => ({
          name: s.name,
          startsOn: s.startsOn,
          endsOn: s.endsOn,
          ...(s.examStartsOn && s.examEndsOn
            ? { examStartsOn: s.examStartsOn, examEndsOn: s.examEndsOn }
            : {}),
          periods: s.periods,
        })),
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["years"] });
      onClose();
    },
  });
  const date = (value: string, onChange: (v: string) => void, label: string) => (
    <Field label={label}>
      {(p) => <Input {...p} type="date" value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
  const setSem = (i: number, patch: Partial<DraftYear["semesters"][number]>) =>
    setY({ ...y, semesters: y.semesters.map((s, k) => (k === i ? { ...s, ...patch } : s)) });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("newYear.add")}
      description={t("newYear.addHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button loading={save.isPending} onClick={() => save.mutate()}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="max-h-[60vh] space-y-5 overflow-y-auto pr-1">
        {save.error ? <Alert tone="danger">{errorText(save.error)}</Alert> : null}
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("newYear.name")} hint={t("newYear.nameHint")} required>
            {(p) => <Input {...p} value={y.name} onChange={(e) => setY({ ...y, name: e.target.value })} />}
          </Field>
          {date(y.startsOn, (v) => setY({ ...y, startsOn: v }), t("newYear.starts"))}
          {date(y.endsOn, (v) => setY({ ...y, endsOn: v }), t("newYear.ends"))}
        </div>
        {y.semesters.map((s, i) => (
          <fieldset key={i} className="space-y-3 rounded-lg border border-surface-line p-4">
            <legend className="px-1 font-semibold">{s.name}</legend>
            <div className="grid gap-3 sm:grid-cols-4">
              {date(s.startsOn, (v) => setSem(i, { startsOn: v }), t("newYear.starts"))}
              {date(s.endsOn, (v) => setSem(i, { endsOn: v }), t("newYear.ends"))}
              {date(s.examStartsOn, (v) => setSem(i, { examStartsOn: v }), t("newYear.examStarts"))}
              {date(s.examEndsOn, (v) => setSem(i, { examEndsOn: v }), t("newYear.examEnds"))}
            </div>
            {s.periods.map((p, k) => (
              <div key={k} className="grid items-end gap-3 sm:grid-cols-3">
                <span className="pb-3 text-sm font-semibold">{p.name}</span>
                {date(
                  p.startsOn,
                  (v) =>
                    setSem(i, { periods: s.periods.map((x, j) => (j === k ? { ...x, startsOn: v } : x)) }),
                  t("newYear.starts"),
                )}
                {date(
                  p.endsOn,
                  (v) => setSem(i, { periods: s.periods.map((x, j) => (j === k ? { ...x, endsOn: v } : x)) }),
                  t("newYear.ends"),
                )}
              </div>
            ))}
          </fieldset>
        ))}
        <fieldset className="space-y-2 rounded-lg border border-surface-line p-4">
          <legend className="px-1 font-semibold">{t("newYear.daysOff")}</legend>
          {y.daysOff.map((d, i) => (
            <div key={i} className="grid items-end gap-3 sm:grid-cols-[10rem_1fr_auto]">
              <Field label={t("newYear.date")}>
                {(p) => (
                  <Input
                    {...p}
                    type="date"
                    value={d.date}
                    onChange={(e) =>
                      setY({
                        ...y,
                        daysOff: y.daysOff.map((x, j) => (j === i ? { ...x, date: e.target.value } : x)),
                      })
                    }
                  />
                )}
              </Field>
              <Field label={t("newYear.what")}>
                {(p) => (
                  <Input
                    {...p}
                    value={d.label}
                    onChange={(e) =>
                      setY({
                        ...y,
                        daysOff: y.daysOff.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)),
                      })
                    }
                  />
                )}
              </Field>
              <Button
                variant="ghost"
                size="sm"
                aria-label={t("setup.remove")}
                icon={<Trash2 className="h-4 w-4" aria-hidden />}
                onClick={() => setY({ ...y, daysOff: y.daysOff.filter((_, j) => j !== i) })}
              />
            </div>
          ))}
          <Button
            size="sm"
            variant="secondary"
            icon={<Plus className="h-4 w-4" aria-hidden />}
            onClick={() => setY({ ...y, daysOff: [...y.daysOff, { date: y.startsOn, label: "" }] })}
          >
            {t("newYear.addDayOff")}
          </Button>
        </fieldset>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ year start

interface PreviewRow {
  classId: string;
  className: string;
  levelName: string;
  isGraduating: boolean;
  students: number;
  promote: number;
  repeat: number;
  graduate: number;
  not_to_return: number;
  conditional: number;
  undecided: number;
  nextClass: { id: string; name: string; sections: { id: string; name: string }[] } | null;
  problem: string | null;
}
interface RunView {
  id: string;
  status: "running" | "done";
  total: number;
  moved: number;
  graduated: number;
  leftSchool: number;
  skipped: { studentId: string; name: string; reason: string }[];
}

export function YearStartPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const years = useYears();
  const planned = (years.data?.data ?? []).filter((y) => y.status === "planned");
  const [toYearId, setToYearId] = useState("");
  const chosen = toYearId || planned[0]?.id || "";
  const preview = useQuery({
    queryKey: ["year-start-preview", chosen],
    queryFn: () =>
      api.get<{
        fromYear: string;
        toYear: string;
        toStartsOn: string;
        rows: PreviewRow[];
        runningId: string | null;
      }>(`/year-starts/preview?toYearId=${chosen}`),
    enabled: !!chosen,
  });
  const [sections, setSections] = useState<Record<string, string>>({});
  const [run, setRun] = useState<RunView | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const p = preview.data;
  const problems = (p?.rows ?? []).filter((r) => r.problem);
  const waiting = useMemo(() => (p?.rows ?? []).reduce((n, r) => n + r.conditional + r.undecided, 0), [p]);

  const start = async () => {
    setBusy(true);
    try {
      let v = await api.post<RunView>("/year-starts", { toYearId: chosen, sections });
      setRun(v);
      while (v.status === "running") {
        v = await api.post<RunView>(`/year-starts/${v.id}/continue`);
        setRun(v);
      }
      toast("success", t("yearStart.finished"));
      await qc.invalidateQueries({ queryKey: ["year-start-preview"] });
    } catch (e) {
      toast("danger", errorText(e));
    } finally {
      setBusy(false);
    }
  };
  const makeCurrent = useMutation({
    mutationFn: () => api.post(`/academic-years/${chosen}/make-current`, { confirm: true }),
    onSuccess: async () => {
      setConfirm(false);
      toast("success", t("yearStart.nowCurrent", { year: p?.toYear ?? "" }));
      await qc.invalidateQueries();
    },
    onError: (e) => {
      setConfirm(false);
      toast("danger", errorText(e));
    },
  });

  return (
    <>
      <PageHeader title={t("nav.yearStart")} help={t("help.yearStart")} />
      {years.isLoading ? (
        <Skeleton className="h-40" />
      ) : !planned.length ? (
        <Card>
          <EmptyState title={t("yearStart.noPlannedYear")} />
          <CardBody>
            <Button asChild variant="secondary">
              <Link to="/setup/years">{t("nav.academicYears")}</Link>
            </Button>
          </CardBody>
        </Card>
      ) : (
        <div className="space-y-5">
          {planned.length > 1 ? (
            <Card>
              <CardBody>
                <Field label={t("yearStart.toYear")}>
                  {(fp) => (
                    <Select {...fp} value={chosen} onChange={(e) => setToYearId(e.target.value)}>
                      {planned.map((y) => (
                        <option key={y.id} value={y.id}>
                          {y.name}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              </CardBody>
            </Card>
          ) : null}
          {preview.error ? (
            <ErrorState error={preview.error} />
          ) : !p ? (
            <Skeleton className="h-40" />
          ) : (
            <>
              <Alert tone="info">{t("yearStart.explain", { from: p.fromYear, to: p.toYear })}</Alert>
              {problems.length ? (
                <Alert tone="warning">
                  {t("yearStart.needNextClass")}{" "}
                  {problems.map((r, i) => (
                    <span key={r.classId}>
                      {i ? ", " : ""}
                      <Link className="font-semibold underline" to={`/setup/classes/${r.classId}`}>
                        {r.className}
                      </Link>
                    </span>
                  ))}
                </Alert>
              ) : null}
              <Card className="overflow-x-auto">
                <table className="min-w-full text-sm">
                  <caption className="sr-only">{t("nav.yearStart")}</caption>
                  <thead>
                    <tr className="border-b border-surface-line bg-surface-sunken text-left">
                      <th scope="col" className="px-3 py-2">
                        {t("results.class")}
                      </th>
                      <th scope="col" className="px-2 py-2 text-center">
                        {t("attRep.students")}
                      </th>
                      <th scope="col" className="px-2 py-2">
                        {t("yearStart.movesUpTo")}
                      </th>
                      <th scope="col" className="px-2 py-2 text-center">
                        {t("promo.d_promote")}
                      </th>
                      <th scope="col" className="px-2 py-2 text-center">
                        {t("promo.d_repeat")}
                      </th>
                      <th scope="col" className="px-2 py-2 text-center">
                        {t("promo.d_graduate")}
                      </th>
                      <th scope="col" className="px-2 py-2 text-center">
                        {t("promo.d_not_to_return")}
                      </th>
                      <th scope="col" className="px-2 py-2 text-center">
                        {t("yearStart.waiting")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {p.rows.map((r) => (
                      <tr key={r.classId} className="border-b border-surface-line last:border-0">
                        <th scope="row" className="px-3 py-2 text-left">
                          <span className="font-semibold">{r.className}</span>
                          <span className="block text-xs text-ink-soft">{r.levelName}</span>
                        </th>
                        <td className="px-2 py-2 text-center">{r.students}</td>
                        <td className="px-2 py-2">
                          {r.nextClass ? (
                            r.nextClass.sections.length > 1 ? (
                              <select
                                aria-label={`${t("yearStart.movesUpTo")} · ${r.className}`}
                                className="h-10 rounded-md border border-surface-line bg-surface px-2"
                                value={sections[r.nextClass.id] ?? r.nextClass.sections[0]!.id}
                                onChange={(e) =>
                                  setSections({ ...sections, [r.nextClass!.id]: e.target.value })
                                }
                              >
                                {r.nextClass.sections.map((s) => (
                                  <option key={s.id} value={s.id}>
                                    {r.nextClass!.name}
                                    {s.name}
                                  </option>
                                ))}
                              </select>
                            ) : (
                              r.nextClass.name
                            )
                          ) : r.isGraduating ? (
                            <Badge variant="info">{t("promo.d_graduate")}</Badge>
                          ) : (
                            <Link className="text-action underline" to={`/setup/classes/${r.classId}`}>
                              {t("yearStart.setNextClass")}
                            </Link>
                          )}
                        </td>
                        <td className="px-2 py-2 text-center">{r.promote}</td>
                        <td className="px-2 py-2 text-center">{r.repeat}</td>
                        <td className="px-2 py-2 text-center">{r.graduate}</td>
                        <td className="px-2 py-2 text-center">{r.not_to_return}</td>
                        <td
                          className={`px-2 py-2 text-center ${r.conditional + r.undecided ? "font-bold text-warning" : ""}`}
                        >
                          {r.conditional + r.undecided}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </Card>
              {waiting ? <Alert tone="warning">{t("yearStart.waitingNote", { n: waiting })}</Alert> : null}
              <div className="flex flex-wrap gap-3">
                <Button
                  icon={<Play className="h-5 w-5" aria-hidden />}
                  loading={busy}
                  disabled={!!problems.length}
                  onClick={() => void start()}
                >
                  {p.runningId ? t("yearStart.continue") : t("yearStart.start")}
                </Button>
              </div>
            </>
          )}
          {run ? (
            <Card>
              <CardHeader
                title={run.status === "done" ? t("yearStart.done") : t("yearStart.working")}
                description={t("yearStart.progress", {
                  moved: run.moved,
                  graduated: run.graduated,
                  left: run.leftSchool,
                  skipped: run.skipped.length,
                  total: run.total,
                })}
              />
              {run.status === "running" ? (
                <CardBody>
                  <progress
                    className="h-3 w-full"
                    max={run.total || 1}
                    value={run.moved + run.graduated + run.leftSchool + run.skipped.length}
                    aria-label={t("yearStart.working")}
                  />
                </CardBody>
              ) : null}
              {run.skipped.length ? (
                <ul className="divide-y divide-surface-line border-t border-surface-line text-sm">
                  {run.skipped.map((s) => (
                    <li key={s.studentId} className="flex justify-between gap-3 px-5 py-2">
                      <Link
                        className="font-semibold text-action hover:underline"
                        to={`/students/${s.studentId}`}
                      >
                        {s.name}
                      </Link>
                      <span className="text-ink-soft">{t(`yearStart.skip_${s.reason}` as never)}</span>
                    </li>
                  ))}
                </ul>
              ) : null}
              {run.status === "done" && p ? (
                <CardBody className="border-t border-surface-line">
                  <Button variant="success" onClick={() => setConfirm(true)}>
                    {t("yearStart.makeCurrent", { year: p.toYear })}
                  </Button>
                </CardBody>
              ) : null}
            </Card>
          ) : null}
        </div>
      )}
      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        message={t("yearStart.makeCurrentConfirm", { to: p?.toYear ?? "", from: p?.fromYear ?? "" })}
        confirmLabel={t("yearStart.makeCurrent", { year: p?.toYear ?? "" })}
        loading={makeCurrent.isPending}
        onConfirm={() => makeCurrent.mutate()}
      />
    </>
  );
}
