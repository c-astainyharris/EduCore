// Conduct, progress and remarks for a class (D53, RES-09). Class teachers fill their own class per
// period; the principal can fill any class and writes the semester remark.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Save } from "lucide-react";
import { DEFAULT_CONDUCT_SCALE } from "@educore/shared";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useYears } from "./setup";

interface Row {
  studentId: string;
  name: string;
  admissionNumber: string;
  conduct: string | null;
  progress: string | null;
  remark: string | null;
}

export function ClassReportsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const meta = useQuery({
    queryKey: ["class-report-sections"],
    queryFn: () =>
      api.get<{ sections: { id: string; label: string }[]; principal: boolean; conductRows: boolean }>(
        "/class-reports/sections",
      ),
  });
  const years = useYears();
  const year = years.data?.data.find((y) => y.status === "current") ?? years.data?.data[0];
  const [sectionId, setSectionId] = useState("");
  const [choice, setChoice] = useState("");
  useEffect(() => {
    if (!sectionId && meta.data?.sections[0]) setSectionId(meta.data.sections[0].id);
  }, [meta.data, sectionId]);
  useEffect(() => {
    if (choice || !year) return;
    const today = new Date().toISOString().slice(0, 10);
    const periods = year.semesters.flatMap((s) => s.periods);
    const now = periods.find(
      (p) => String(p.startsOn).slice(0, 10) <= today && String(p.endsOn).slice(0, 10) >= today,
    );
    const p = now ?? periods[0];
    if (p) setChoice(`period:${p.id}`);
  }, [year, choice]);
  const [scope, scopeId] = choice.split(":") as ["period" | "semester", string];
  const q = useQuery({
    queryKey: ["class-reports", sectionId, choice],
    queryFn: () =>
      api.get<{ rows: Row[] }>(`/class-reports?sectionId=${sectionId}&scope=${scope}&scopeId=${scopeId}`),
    enabled: !!sectionId && !!scopeId,
  });
  const [edits, setEdits] = useState<Record<string, Partial<Row>>>({});
  useEffect(() => setEdits({}), [sectionId, choice]);
  const value = <K extends keyof Row>(r: Row, k: K): Row[K] => (edits[r.studentId]?.[k] as Row[K]) ?? r[k];
  const set = (id: string, patch: Partial<Row>) => setEdits((e) => ({ ...e, [id]: { ...e[id], ...patch } }));
  const changed = Object.keys(edits).length;
  const save = useMutation({
    mutationFn: () =>
      api.put<{ saved: number; cardsUpdated: number }>("/class-reports", {
        sectionId,
        scope,
        scopeId,
        rows: Object.entries(edits).map(([studentId, e]) => ({
          studentId,
          ...(e.conduct !== undefined ? { conduct: e.conduct || null } : {}),
          ...(e.progress !== undefined ? { progress: e.progress || null } : {}),
          ...(e.remark !== undefined ? { remark: e.remark ? e.remark : null } : {}),
        })),
      }),
    onSuccess: async (r) => {
      toast(
        "success",
        r.cardsUpdated ? t("classReport.savedCards", { n: r.cardsUpdated }) : t("toast.saved"),
      );
      setEdits({});
      await qc.invalidateQueries({ queryKey: ["class-reports"] });
    },
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });

  const options = useMemo(() => {
    if (!year) return [];
    return year.semesters.flatMap((s) => [
      ...s.periods.map((p) => ({ value: `period:${p.id}`, label: p.name, group: s.name })),
      ...(meta.data?.principal
        ? [
            {
              value: `semester:${s.id}`,
              label: t("classReport.principalRemarkFor", { term: s.name }),
              group: s.name,
            },
          ]
        : []),
    ]);
  }, [year, meta.data]);
  const groups = [...new Set(options.map((o) => o.group))];
  const showMarks = scope === "period" && meta.data?.conductRows !== false;
  const codes = DEFAULT_CONDUCT_SCALE;

  if (meta.isLoading) return <Skeleton className="h-64" />;
  if (meta.error) return <ErrorState error={meta.error} />;
  if (!meta.data!.sections.length)
    return (
      <>
        <PageHeader title={t("nav.classReports")} help={t("help.classReports")} />
        <Card>
          <EmptyState title={t("classReport.notClassTeacher")} />
        </Card>
      </>
    );
  return (
    <>
      <PageHeader
        title={t("nav.classReports")}
        help={t("help.classReports")}
        action={
          <Button
            icon={<Save className="h-5 w-5" aria-hidden />}
            disabled={!changed}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {changed ? t("classReport.saveCount", { n: changed }) : t("action.save")}
          </Button>
        }
      />
      <Card className="mb-5">
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label={t("results.class")} required>
            {(p) => (
              <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                {meta.data!.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("results.for")} required>
            {(p) => (
              <Select {...p} value={choice} onChange={(e) => setChoice(e.target.value)}>
                {groups.map((g) => (
                  <optgroup key={g} label={g}>
                    {options
                      .filter((o) => o.group === g)
                      .map((o) => (
                        <option key={o.value} value={o.value}>
                          {o.label}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </Select>
            )}
          </Field>
        </CardBody>
      </Card>
      <div className="mb-5">
        <Alert tone="info">
          {scope === "semester" ? t("classReport.principalHelp") : t("classReport.teacherHelp")}
          {showMarks ? (
            <span className="mt-1 block text-sm">
              {codes.map((c) => `${c.code} = ${c.label}`).join(" · ")}
            </span>
          ) : null}
        </Alert>
      </div>
      <Card>
        {q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !q.data ? (
          <Skeleton className="m-4 h-40" />
        ) : !q.data.rows.length ? (
          <EmptyState title={t("results.noStudents")} />
        ) : (
          <ul className="divide-y divide-surface-line">
            {q.data.rows.map((r) => {
              const remark = value(r, "remark") ?? "";
              return (
                <li
                  key={r.studentId}
                  className="grid gap-3 px-5 py-4 md:grid-cols-[14rem_auto_1fr] md:items-start"
                >
                  <div>
                    <div className="font-semibold">{r.name}</div>
                    <div className="font-mono text-xs text-ink-soft">{r.admissionNumber}</div>
                  </div>
                  {showMarks ? (
                    <div className="flex gap-3">
                      {(["conduct", "progress"] as const).map((k) => (
                        <label key={k} className="text-sm">
                          <span className="mb-1 block text-ink-soft">
                            {t(k === "conduct" ? "pdf.conduct" : "pdf.progress")}
                          </span>
                          <select
                            aria-label={`${t(k === "conduct" ? "pdf.conduct" : "pdf.progress")} · ${r.name}`}
                            className="h-11 rounded-md border border-surface-line bg-surface px-2"
                            value={value(r, k) ?? ""}
                            onChange={(e) => set(r.studentId, { [k]: e.target.value })}
                          >
                            <option value="">—</option>
                            {codes.map((c) => (
                              <option key={c.code} value={c.code}>
                                {c.code}
                              </option>
                            ))}
                          </select>
                        </label>
                      ))}
                    </div>
                  ) : (
                    <span className="hidden md:block" />
                  )}
                  <label className="block text-sm">
                    <span className="mb-1 flex justify-between text-ink-soft">
                      <span>{scope === "semester" ? t("pdf.principalRemark") : t("pdf.teacherRemark")}</span>
                      <span aria-live="polite" className={remark.length > 300 ? "font-bold text-danger" : ""}>
                        {remark.length}/300
                      </span>
                    </span>
                    <Textarea
                      aria-label={`${scope === "semester" ? t("pdf.principalRemark") : t("pdf.teacherRemark")} · ${r.name}`}
                      rows={2}
                      maxLength={300}
                      value={remark}
                      onChange={(e) => set(r.studentId, { remark: e.target.value })}
                    />
                  </label>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </>
  );
}
