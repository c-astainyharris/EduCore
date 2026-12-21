import { useState } from "react";
import { Link } from "react-router-dom";
import { AddClassDialog, AddSubjectDialog, SubjectRowActions } from "./setupClasses";
import { PromotionRulesButton } from "./promotions";
import { AddYearButton } from "./newYear";
import { AddDayOffButton, AddPeriodButton, AddSemesterButton, LockPeriodButton } from "./calendarSetup";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, Circle, Lock, Plus, Scale } from "lucide-react";
import { STAGES, type Stage } from "@educore/shared";
import { t, type WordKey } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { DataTable } from "@/components/ui/table";
import { useToast } from "@/components/ui/toast";

export interface Level {
  id: string;
  name: string;
  stage: Stage;
  gradingKind: "number" | "rating";
  studentSignIn: boolean;
  classes: {
    id: string;
    name: string;
    isGraduating: boolean;
    nextClassId?: string | null;
    sections: { id: string; name: string; label: string }[];
  }[];
}
export interface Year {
  id: string;
  name: string;
  startsOn: string;
  endsOn: string;
  status: string;
  daysOff?: { date: string; label: string }[];
  semesters: {
    id: string;
    name: string;
    sequence: number;
    startsOn: string;
    endsOn: string;
    examStartsOn?: string | null;
    examEndsOn?: string | null;
    locked?: boolean;
    periods: {
      id: string;
      name: string;
      sequence: number;
      startsOn: string;
      endsOn: string;
      locked: boolean;
    }[];
  }[];
}
export interface Subject {
  id: string;
  code: string;
  name: string;
  kind: string;
}

export const useLevels = () =>
  useQuery({ queryKey: ["levels"], queryFn: () => api.get<{ data: Level[] }>("/levels") });
export const useYears = () =>
  useQuery({ queryKey: ["years"], queryFn: () => api.get<{ data: Year[] }>("/academic-years") });
export const useSubjects = () =>
  useQuery({ queryKey: ["subjects"], queryFn: () => api.get<{ data: Subject[] }>("/subjects") });

const STAGE_WORD: Record<Stage, WordKey> = {
  nursery: "stage.nursery",
  kindergarten: "stage.kindergarten",
  elementary: "stage.elementary",
  junior_high: "stage.juniorHigh",
  senior_high: "stage.seniorHigh",
};
export const stageWord = (s: Stage) => t(STAGE_WORD[s]);
const day = (v: string) => v.slice(0, 10);

export function YearsPage() {
  const q = useYears();
  const { can } = useSession();
  return (
    <>
      <PageHeader
        title={t("nav.academicYears")}
        help={t("help.academicYears")}
        action={can("academic.setup") ? <AddYearButton /> : null}
      />
      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data!.data.length === 0 ? (
        <Card>
          <EmptyState title={t("empty.years")} />
        </Card>
      ) : (
        <div className="space-y-5">
          {q.data!.data.map((y) => {
            const planned = y.status === "planned";
            const edit = planned && can("academic.setup");
            return (
              <Card key={y.id}>
                <CardHeader
                  title={y.name}
                  description={`${day(y.startsOn)} – ${day(y.endsOn)}`}
                  action={
                    <div className="flex flex-wrap items-center gap-2">
                      {edit ? <AddSemesterButton year={y} /> : null}
                      {edit ? <AddDayOffButton year={y} /> : null}
                      <StatusBadge status={y.status} />
                    </div>
                  }
                />
                <CardBody className="grid gap-4 md:grid-cols-2">
                  {y.semesters.map((s) => (
                    <div key={s.id} className="rounded-lg border border-surface-line">
                      <div className="flex items-center justify-between border-b border-surface-line bg-surface-muted px-4 py-2 font-semibold">
                        <span>
                          {s.name}
                          {s.examStartsOn && s.examEndsOn ? (
                            <span className="block text-xs font-normal text-ink-soft">
                              {t("years.exams", {
                                from: day(s.examStartsOn),
                                to: day(s.examEndsOn),
                              })}
                            </span>
                          ) : null}
                        </span>
                        {edit ? <AddPeriodButton semester={s} /> : null}
                      </div>
                      <ul className="divide-y divide-surface-line text-sm">
                        {s.periods.map((p) => (
                          <li key={p.id} className="flex items-center justify-between px-4 py-2">
                            <span>{p.name}</span>
                            <span className="flex items-center gap-2 text-ink-soft">
                              {day(p.startsOn)} – {day(p.endsOn)}
                              {p.locked ? (
                                <Lock className="h-4 w-4 text-warning" aria-label={t("years.locked")} />
                              ) : can("grading.setup") ? (
                                <LockPeriodButton period={p} />
                              ) : null}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ))}
                  {y.daysOff && y.daysOff.length > 0 ? (
                    <div className="rounded-lg border border-surface-line md:col-span-2">
                      <div className="border-b border-surface-line bg-surface-muted px-4 py-2 font-semibold">
                        {t("newYear.daysOff")}
                      </div>
                      <ul className="divide-y divide-surface-line text-sm">
                        {y.daysOff.map((o) => (
                          <li key={o.date} className="flex items-center justify-between px-4 py-2">
                            <span>{o.label}</span>
                            <span className="text-ink-soft">{o.date}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </CardBody>
              </Card>
            );
          })}
        </div>
      )}
    </>
  );
}

export function LevelsPage() {
  const q = useLevels();
  const { can } = useSession();
  const [open, setOpen] = useState(false);
  const [addTo, setAddTo] = useState<Level | null>(null);
  const schemesQ = useQuery({
    queryKey: ["grading-schemes"],
    queryFn: () => api.get<{ data: LevelScheme[] }>("/grading-schemes"),
    enabled: can("grading.setup"),
  });
  const schemesOf = (levelId: string) =>
    schemesQ.data?.data.find((s) => s.levelId === levelId)?.schemes ?? null;
  return (
    <>
      <PageHeader
        title={t("nav.levelsClasses")}
        help={t("help.levelsClasses")}
        action={
          can("academic.setup") ? (
            <Button icon={<Plus className="h-5 w-5" aria-hidden />} onClick={() => setOpen(true)}>
              {t("levels.add")}
            </Button>
          ) : null
        }
      />
      <SetupChecklist />
      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : q.data!.data.length === 0 ? (
        <Card>
          <EmptyState title={t("empty.levels")} />
        </Card>
      ) : (
        <div className="grid gap-5 md:grid-cols-2">
          {q.data!.data.map((l) => (
            <Card key={l.id}>
              <CardHeader
                title={l.name}
                description={stageWord(l.stage)}
                action={
                  <div className="flex flex-wrap gap-1">
                    <Badge variant={l.gradingKind === "rating" ? "info" : "neutral"}>
                      {l.gradingKind === "rating" ? t("levels.ratings") : t("levels.numbers")}
                    </Badge>
                    {l.studentSignIn ? <Badge variant="success">{t("levels.studentSignIn")}</Badge> : null}
                  </div>
                }
              />
              <CardBody className="space-y-3">
                {l.classes.length === 0 ? (
                  <p className="text-sm text-ink-soft">{t("empty.classes")}</p>
                ) : (
                  <ul className="flex flex-wrap gap-2">
                    {l.classes.map((c) => (
                      <li key={c.id}>
                        <Link
                          to={`/setup/classes/${c.id}`}
                          className="inline-flex rounded-md bg-surface-muted px-3 py-1.5 text-sm font-medium hover:bg-action/10 hover:text-action"
                        >
                          {c.name}
                          {c.sections.length > 1 ? ` (${c.sections.map((s) => s.name).join(", ")})` : ""}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                {can("academic.setup") ? (
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Plus className="h-4 w-4" aria-hidden />}
                    onClick={() => setAddTo(l)}
                  >
                    {t("setup.addClass")}
                  </Button>
                ) : null}
                <div className="flex flex-wrap gap-2">
                  <PromotionRulesButton level={l} />
                  <LevelSchemesButton level={l} schemes={schemesOf(l.id)} />
                </div>
              </CardBody>
            </Card>
          ))}
        </div>
      )}
      {addTo ? <AddClassDialog level={addTo} onClose={() => setAddTo(null)} /> : null}
      <AddLevelDialog open={open} onOpenChange={setOpen} />
    </>
  );
}

function AddLevelDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState("");
  const [stage, setStage] = useState<Stage>("elementary");
  const m = useMutation({
    mutationFn: () => api.post("/levels", { name, stage }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["levels"] });
      toast("success", t("toast.saved"));
      setName("");
      onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("levels.add")}
      description={t("levels.addHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("action.cancel")}
          </Button>
          <Button onClick={() => m.mutate()} loading={m.isPending} disabled={name.trim().length < 2}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {m.error ? (
          <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
        ) : null}
        <Field label={t("levels.name")} required>
          {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("levels.stage")} required hint={t("levels.stageHint")}>
          {(p) => (
            <Select {...p} value={stage} onChange={(e) => setStage(e.target.value as Stage)}>
              {STAGES.map((s) => (
                <option key={s} value={s}>
                  {stageWord(s)}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </Dialog>
  );
}

export function SubjectsPage() {
  const q = useSubjects();
  const { can } = useSession();
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader
        title={t("nav.subjects")}
        help={t("help.subjects")}
        action={
          can("academic.setup") ? (
            <Button icon={<Plus className="h-5 w-5" aria-hidden />} onClick={() => setAdding(true)}>
              {t("setup.addSubject")}
            </Button>
          ) : null
        }
      />
      {adding ? <AddSubjectDialog onClose={() => setAdding(false)} /> : null}
      <Card>
        {q.isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data!.data.length === 0 ? (
          <EmptyState title={t("empty.subjects")} />
        ) : (
          <DataTable
            rows={q.data!.data}
            rowKey={(r) => r.id}
            mobileTitle={(r) => r.name}
            columns={[
              {
                key: "name",
                header: t("subjects.name"),
                cell: (r) => <span className="font-semibold">{r.name}</span>,
                hideOnMobile: true,
              },
              {
                key: "code",
                header: t("subjects.code"),
                cell: (r) => <span className="font-mono text-xs">{r.code}</span>,
              },
              {
                key: "kind",
                header: t("subjects.kind"),
                cell: (r) => (r.kind === "skill_area" ? t("levels.ratings") : t("levels.numbers")),
              },
              ...(can("academic.setup")
                ? [
                    {
                      key: "act",
                      header: <span className="sr-only">{t("action.more")}</span>,
                      cell: (r: Subject) => <SubjectRowActions subject={r} />,
                    },
                  ]
                : []),
            ]}
          />
        )}
      </Card>
    </>
  );
}

// ------------------------------------------------------------------ grading rules & checklist

interface SchemeVersion {
  id: string;
  version: number;
  kind: string;
  definition: Record<string, unknown>;
}
interface LevelScheme {
  levelId: string;
  levelName: string;
  gradingKind: string;
  schemes: SchemeVersion[];
}

const CHECK_KEYS = [
  "hasLevels",
  "hasClass",
  "hasSections",
  "hasSubjects",
  "hasCurrentYear",
  "hasGradingSchemes",
  "hasClassSubjects",
  "hasTeachers",
] as const;

/** SCH-09: what is still missing before the school can run every part of EduCore. */
function SetupChecklist() {
  const { can } = useSession();
  const q = useQuery({
    queryKey: ["setup-checklist"],
    queryFn: () =>
      api.get<{ data: { checks: Record<string, boolean>; complete: boolean } }>("/setup-checklist"),
    enabled: can("school.settings.manage"),
  });
  if (!can("school.settings.manage") || q.isLoading || q.error || !q.data) return null;
  const { checks, complete } = q.data.data;
  return (
    <Card className="mb-5">
      <CardHeader
        title={t("checklist.title")}
        description={t("checklist.help")}
        action={complete ? <Badge variant="success">{t("checklist.complete")}</Badge> : null}
      />
      <CardBody>
        <ul className="grid gap-2 sm:grid-cols-2">
          {CHECK_KEYS.map((k) => (
            <li key={k} className="flex items-center gap-2 text-sm">
              {checks[k] ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-success" aria-hidden />
              ) : (
                <Circle className="h-4 w-4 shrink-0 text-ink-soft" aria-hidden />
              )}
              <span className={checks[k] ? "text-ink-soft" : "font-medium"}>
                {t(`checklist.${k}` as WordKey)}
              </span>
            </li>
          ))}
        </ul>
      </CardBody>
    </Card>
  );
}

/** SCH-05: a level's grading rules versions; sets up the first version when none exists. */
function LevelSchemesButton({ level, schemes }: { level: Level; schemes: SchemeVersion[] | null }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const setup = useMutation({
    mutationFn: () =>
      api.post("/grading-schemes", { levelId: level.id, kind: level.gradingKind, definition: {} }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["grading-schemes"] });
    },
  });
  if (schemes === null) return null;
  if (schemes.length === 0)
    return (
      <Button
        size="sm"
        variant="secondary"
        icon={<Scale className="h-4 w-4" aria-hidden />}
        loading={setup.isPending}
        onClick={() => setup.mutate()}
      >
        {t("grading.setUp")}
      </Button>
    );
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        icon={<Scale className="h-4 w-4" aria-hidden />}
        onClick={() => setOpen(true)}
      >
        {t("grading.rules")}
      </Button>
      {open ? <SchemesDialog level={level} schemes={schemes} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function schemeSummary(s: SchemeVersion): string {
  const def = s.definition;
  if (s.kind === "rating") {
    const scale = Array.isArray(def.scale) ? def.scale : [];
    const areas = def.skillAreas && typeof def.skillAreas === "object" ? def.skillAreas : {};
    return [
      t("grading.ratingWords", { count: scale.length }),
      t("grading.skillAreas", { count: Object.keys(areas).length }),
    ].join(" · ");
  }
  const parts = [
    typeof def.passMark === "number" ? t("grading.passMarkShort", { mark: def.passMark }) : null,
    Array.isArray(def.categories) ? t("grading.categories", { count: def.categories.length }) : null,
    Array.isArray(def.bands) ? t("grading.gradeBands", { count: def.bands.length }) : null,
  ].filter(Boolean);
  return parts.join(" · ");
}

function SchemesDialog({
  level,
  schemes,
  onClose,
}: {
  level: Level;
  schemes: SchemeVersion[];
  onClose: () => void;
}) {
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={`${t("grading.rules")} · ${level.name}`}
      description={t("grading.rulesHelp")}
      footer={
        <Button variant="secondary" onClick={onClose}>
          {t("action.close")}
        </Button>
      }
    >
      <ul className="divide-y divide-surface-line">
        {schemes.map((s) => (
          <li key={s.id} className="flex items-center justify-between gap-3 py-2 text-sm">
            <span className="font-semibold">{t("grading.version", { version: s.version })}</span>
            <span className="text-ink-soft">{schemeSummary(s)}</span>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}
