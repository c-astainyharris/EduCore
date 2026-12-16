import { useState } from "react";
import { Link } from "react-router-dom";
import { AddClassDialog, AddSubjectDialog, SubjectRowActions } from "./setupClasses";
import { PromotionRulesButton } from "./promotions";
import { AddYearButton } from "./newYear";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock, Plus } from "lucide-react";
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
          {q.data!.data.map((y) => (
            <Card key={y.id}>
              <CardHeader
                title={y.name}
                description={`${day(y.startsOn)} – ${day(y.endsOn)}`}
                action={<StatusBadge status={y.status} />}
              />
              <CardBody className="grid gap-4 md:grid-cols-2">
                {y.semesters.map((s) => (
                  <div key={s.id} className="rounded-lg border border-surface-line">
                    <div className="border-b border-surface-line bg-surface-muted px-4 py-2 font-semibold">
                      {s.name}
                    </div>
                    <ul className="divide-y divide-surface-line text-sm">
                      {s.periods.map((p) => (
                        <li key={p.id} className="flex items-center justify-between px-4 py-2">
                          <span>{p.name}</span>
                          <span className="flex items-center gap-2 text-ink-soft">
                            {day(p.startsOn)} – {day(p.endsOn)}
                            {p.locked ? (
                              <Lock className="h-4 w-4 text-warning" aria-label={t("years.locked")} />
                            ) : null}
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                ))}
              </CardBody>
            </Card>
          ))}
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
                <PromotionRulesButton level={l} />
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
