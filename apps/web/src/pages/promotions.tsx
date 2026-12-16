// Promotion and summer school (STU-13, D62). EduCore suggests from the level's rules; the principal
// decides (a different decision needs a reason) and enters summer school marks, which settle the student.
import { useEffect, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Save, Scale } from "lucide-react";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useLevels, type Level } from "./setup";

type Decision = "promote" | "conditional" | "repeat" | "graduate" | "not_to_return";
interface Rules {
  repeatBelowAverage: number;
  redAllowed: number;
  summerMaxRed: number;
}
interface PromotionRow {
  studentId: string;
  name: string;
  admissionNumber: string;
  subjects: { subjectId: string; name: string; isCore: boolean; yearly: number | null }[];
  generalAverage: string | null;
  suggestion: Decision | null;
  why: string;
  redSubjectIds: string[];
  decision: {
    decision: Decision;
    reason: string | null;
    summerSubjectIds: string[];
    suggestion: Decision | null;
  } | null;
  summer: { subjectId: string; score: number }[];
}
interface PromotionData {
  yearName: string;
  className: string;
  isGraduatingClass: boolean;
  passMark: number;
  rules: Rules;
  rows: PromotionRow[];
}

const errorText = (e: unknown) =>
  isApiError(e) ? (Object.values(e.fields ?? {})[0] ?? e.message) : t("error.INTERNAL");
export const decisionWord = (d: Decision | null) => (d ? t(`promo.d_${d}`) : t("promo.notComplete"));

export function PromotionsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const levels = useLevels();
  const sections = (levels.data?.data ?? []).filter((l) => l.gradingKind === "number");
  const [sectionId, setSectionId] = useState("");
  useEffect(() => {
    const first = sections.flatMap((l) => l.classes.flatMap((c) => c.sections))[0];
    if (!sectionId && first) setSectionId(first.id);
  }, [sections, sectionId]);
  const q = useQuery({
    queryKey: ["promotions", sectionId],
    queryFn: () => api.get<PromotionData>(`/promotions?sectionId=${sectionId}`),
    enabled: !!sectionId,
  });
  const [choice, setChoice] = useState<Record<string, { decision?: Decision; reason?: string }>>({});
  useEffect(() => setChoice({}), [sectionId]);
  const [summerFor, setSummerFor] = useState<PromotionRow | null>(null);

  const d = q.data;
  const pending = Object.entries(choice).filter(([, c]) => c.decision);
  const save = useMutation({
    mutationFn: () =>
      api.post<{ saved: number; overrides: number }>("/promotions/decide", {
        sectionId,
        decisions: pending.map(([studentId, c]) => ({
          studentId,
          decision: c.decision,
          ...(c.reason?.trim() ? { reason: c.reason.trim() } : {}),
        })),
      }),
    onSuccess: async (r) => {
      toast("success", t("promo.saved", { n: r.saved }));
      setChoice({});
      await qc.invalidateQueries({ queryKey: ["promotions"] });
    },
    onError: (e) => toast("danger", errorText(e)),
  });
  const options: Decision[] = d?.isGraduatingClass
    ? ["graduate", "conditional", "repeat", "not_to_return"]
    : ["promote", "conditional", "repeat", "not_to_return"];
  const subjectName = (r: PromotionRow, id: string) => r.subjects.find((s) => s.subjectId === id)?.name ?? "";

  return (
    <>
      <PageHeader
        title={t("nav.promotions")}
        help={t("help.promotions")}
        action={
          <Button
            icon={<Save className="h-5 w-5" aria-hidden />}
            disabled={!pending.length}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {pending.length ? t("promo.saveCount", { n: pending.length }) : t("action.save")}
          </Button>
        }
      />
      <Card className="mb-5">
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label={t("results.class")} required>
            {(p) => (
              <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                {sections.map((l) => (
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
          {d ? (
            <div className="text-sm">
              <div className="font-semibold">{t("promo.rulesTitle", { year: d.yearName })}</div>
              <div className="text-ink-soft">
                {t("promo.rulesLine", {
                  avg: d.rules.repeatBelowAverage,
                  pass: d.passMark,
                  allowed: d.rules.redAllowed,
                  summer: d.rules.summerMaxRed,
                })}
              </div>
            </div>
          ) : null}
        </CardBody>
      </Card>
      <Card>
        {q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : !d ? (
          <Skeleton className="m-4 h-40" />
        ) : !d.rows.length ? (
          <EmptyState title={t("results.noStudents")} />
        ) : (
          <ul className="divide-y divide-surface-line">
            {d.rows.map((r) => {
              const c = choice[r.studentId] ?? {};
              const current = c.decision ?? r.decision?.decision ?? r.suggestion ?? "";
              const differs = !!c.decision && c.decision !== r.suggestion;
              const red = r.redSubjectIds.map((id) => subjectName(r, id));
              return (
                <li
                  key={r.studentId}
                  className="grid gap-3 px-5 py-4 lg:grid-cols-[16rem_1fr_auto] lg:items-start"
                >
                  <div>
                    <div className="font-semibold">{r.name}</div>
                    <div className="font-mono text-xs text-ink-soft">{r.admissionNumber}</div>
                    <div className="mt-1 text-sm">
                      {t("promo.average")}: <b>{r.generalAverage ?? "—"}</b>
                      {red.length ? (
                        <span className="block text-danger">
                          {t("promo.red", { n: red.length })}: {red.join(", ")}
                        </span>
                      ) : null}
                    </div>
                  </div>
                  <div className="space-y-2 text-sm">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-ink-soft">{t("promo.suggestion")}:</span>
                      <Badge
                        variant={
                          r.suggestion === "repeat"
                            ? "danger"
                            : r.suggestion === "conditional"
                              ? "warning"
                              : r.suggestion
                                ? "success"
                                : "neutral"
                        }
                      >
                        {decisionWord(r.suggestion)}
                      </Badge>
                      {r.decision ? (
                        <>
                          <span className="text-ink-soft">{t("promo.decided")}:</span>
                          <Badge variant="info">{decisionWord(r.decision.decision)}</Badge>
                        </>
                      ) : null}
                    </div>
                    {r.decision?.summerSubjectIds.length ? (
                      <div className="text-ink-soft">
                        {t("promo.summerSubjects")}:{" "}
                        {r.decision.summerSubjectIds.map((id) => subjectName(r, id)).join(", ")}
                        {r.summer.length
                          ? ` · ${r.summer.map((s) => `${subjectName(r, s.subjectId)} ${s.score}`).join(", ")}`
                          : ""}
                      </div>
                    ) : null}
                    {r.decision?.reason ? <div className="text-ink-soft">{r.decision.reason}</div> : null}
                    {differs ? (
                      <Field label={t("promo.whyDifferent")} hint={t("form.reasonHint")} required>
                        {(p) => (
                          <Input
                            {...p}
                            value={c.reason ?? ""}
                            onChange={(e) =>
                              setChoice((x) => ({ ...x, [r.studentId]: { ...c, reason: e.target.value } }))
                            }
                          />
                        )}
                      </Field>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-end gap-2">
                    <label className="text-sm">
                      <span className="mb-1 block text-ink-soft">{t("promo.decision")}</span>
                      <select
                        aria-label={`${t("promo.decision")} · ${r.name}`}
                        className="h-11 rounded-md border border-surface-line bg-surface px-2"
                        disabled={!r.suggestion}
                        value={current}
                        onChange={(e) =>
                          setChoice((x) => ({
                            ...x,
                            [r.studentId]: { ...c, decision: e.target.value as Decision },
                          }))
                        }
                      >
                        {!r.suggestion ? <option value="">{t("promo.notComplete")}</option> : null}
                        {options.map((o) => (
                          <option key={o} value={o}>
                            {decisionWord(o)}
                          </option>
                        ))}
                      </select>
                    </label>
                    {r.decision?.summerSubjectIds.length ? (
                      <Button size="sm" variant="secondary" onClick={() => setSummerFor(r)}>
                        {t("promo.summerMarks")}
                      </Button>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
      {summerFor && d ? (
        <SummerDialog row={summerFor} passMark={d.passMark} onClose={() => setSummerFor(null)} />
      ) : null}
    </>
  );
}

function SummerDialog({
  row,
  passMark,
  onClose,
}: {
  row: PromotionRow;
  passMark: number;
  onClose: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const ids = row.decision!.summerSubjectIds;
  const [scores, setScores] = useState<Record<string, string>>(
    Object.fromEntries(
      ids.map((id) => [id, String(row.summer.find((s) => s.subjectId === id)?.score ?? "")]),
    ),
  );
  const filled = ids.filter((id) => scores[id]?.trim() !== "" && !Number.isNaN(Number(scores[id])));
  const save = useMutation({
    mutationFn: () =>
      api.put<{ outcome: Decision | null }>(`/promotions/${row.studentId}/summer-school`, {
        scores: filled.map((id) => ({ subjectId: id, score: Number(scores[id]) })),
      }),
    onSuccess: async (r) => {
      toast(
        "success",
        r.outcome ? t("promo.summerOutcome", { outcome: decisionWord(r.outcome) }) : t("toast.saved"),
      );
      await qc.invalidateQueries({ queryKey: ["promotions"] });
      onClose();
    },
    onError: (e) => toast("danger", errorText(e)),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t("promo.summerMarks")} · ${row.name}`}
      description={t("promo.summerHelp", { pass: passMark })}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button disabled={!filled.length} loading={save.isPending} onClick={() => save.mutate()}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {ids.map((id) => (
          <Field key={id} label={row.subjects.find((s) => s.subjectId === id)?.name ?? ""}>
            {(p) => (
              <Input
                {...p}
                inputMode="decimal"
                value={scores[id] ?? ""}
                onChange={(e) => setScores((x) => ({ ...x, [id]: e.target.value }))}
              />
            )}
          </Field>
        ))}
      </div>
    </Dialog>
  );
}

/** Promotion rules for one level, on the Levels page (D62). */
export function PromotionRulesButton({ level }: { level: Level }) {
  const { can } = useSession();
  const [open, setOpen] = useState(false);
  if (level.gradingKind !== "number" || !can(["grading.setup", "promotion.decide", "academic.setup"]))
    return null;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        icon={<Scale className="h-4 w-4" aria-hidden />}
        onClick={() => setOpen(true)}
      >
        {t("promo.rulesButton")}
      </Button>
      {open ? <PromotionRulesDialog level={level} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PromotionRulesDialog({ level, onClose }: { level: Level; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const edit = can("grading.setup");
  const q = useQuery({
    queryKey: ["grading-rules", level.id],
    queryFn: () =>
      api.get<Rules & { passMark: number; version: number }>(`/levels/${level.id}/grading-rules`),
  });
  const [f, setF] = useState<{
    passMark: string;
    repeatBelowAverage: string;
    redAllowed: string;
    summerMaxRed: string;
    reason: string;
  } | null>(null);
  useEffect(() => {
    if (q.data && !f)
      setF({
        passMark: String(q.data.passMark),
        repeatBelowAverage: String(q.data.repeatBelowAverage),
        redAllowed: String(q.data.redAllowed),
        summerMaxRed: String(q.data.summerMaxRed),
        reason: "",
      });
  }, [q.data, f]);
  const save = useMutation({
    mutationFn: () =>
      api.put(`/levels/${level.id}/promotion-rules`, {
        passMark: Number(f!.passMark),
        repeatBelowAverage: Number(f!.repeatBelowAverage),
        redAllowed: Number(f!.redAllowed),
        summerMaxRed: Number(f!.summerMaxRed),
        reason: f!.reason,
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["grading-rules"] });
      await qc.invalidateQueries({ queryKey: ["promotions"] });
      onClose();
    },
  });
  const num = (
    k: "passMark" | "repeatBelowAverage" | "redAllowed" | "summerMaxRed",
    label: string,
    hint: string,
  ) => (
    <Field label={label} hint={hint} required>
      {(p) => (
        <Input
          {...p}
          type="number"
          min={0}
          max={100}
          disabled={!edit}
          className="max-w-[8rem]"
          value={f![k]}
          onChange={(e) => setF({ ...f!, [k]: e.target.value })}
        />
      )}
    </Field>
  );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t("promo.rulesButton")} · ${level.name}`}
      description={t("promo.rulesHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {edit ? t("action.cancel") : t("action.close")}
          </Button>
          {edit ? (
            <Button
              loading={save.isPending}
              disabled={!f || f.reason.trim().length < 10}
              onClick={() => save.mutate()}
            >
              {t("action.save")}
            </Button>
          ) : null}
        </>
      }
    >
      {!f ? (
        <Skeleton className="h-40" />
      ) : (
        <div className="space-y-4">
          {save.error ? <Alert tone="danger">{errorText(save.error)}</Alert> : null}
          {num("passMark", t("promo.passMark"), t("promo.passMarkHint"))}
          {num("repeatBelowAverage", t("promo.repeatBelow"), t("promo.repeatBelowHint"))}
          {num("redAllowed", t("promo.redAllowed"), t("promo.redAllowedHint"))}
          {num("summerMaxRed", t("promo.summerMax"), t("promo.summerMaxHint"))}
          <p className="rounded-md bg-surface-muted p-3 text-sm">
            {t("promo.rulesLine", {
              avg: f.repeatBelowAverage,
              pass: f.passMark,
              allowed: f.redAllowed,
              summer: f.summerMaxRed,
            })}
          </p>
          {edit ? (
            <Field label={t("form.reason")} hint={t("promo.rulesReasonHint")} required>
              {(p) => (
                <Input {...p} value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} />
              )}
            </Field>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}
