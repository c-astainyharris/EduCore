// School setup screens (SCH-03, SCH-04, SCH-06; D61): add classes and sections, subjects, the
// subjects each class takes, and who teaches each subject (and is class teacher) in each section.
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowDown, ArrowLeft, ArrowUp, Archive, Pencil, Plus, Save } from "lucide-react";
import { isWordKey } from "@educore/shared";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { useLevels, useSubjects, type Level } from "./setup";

/** Plain words for "cannot be done" answers from setup routes. */
export function setupError(e: unknown): string {
  if (!isApiError(e)) return t("error.INTERNAL");
  const key = `setup.err_${String(e.details?.reason ?? "")}`;
  const extra = (e.details?.subjects ?? e.details?.classes) as string[] | undefined;
  if (isWordKey(key)) {
    const base = t(key as never, { count: String(e.details?.count ?? "") });
    return extra?.length ? `${base} ${extra.join(", ")}` : base;
  }
  return Object.values(e.fields ?? {})[0] ?? e.message;
}

// ------------------------------------------------------------------ add a class

export function AddClassDialog({ level, onClose }: { level: Level; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState("");
  const [sections, setSections] = useState("A");
  const [graduating, setGraduating] = useState(false);
  const names = sections
    .split(/[,\s]+/)
    .map((x) => x.trim())
    .filter(Boolean);
  const m = useMutation({
    mutationFn: () =>
      api.post<{ id: string }>("/classes", {
        levelId: level.id,
        name,
        sections: names,
        isGraduating: graduating,
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["levels"] });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("setup.addClassTo", { level: level.name })}
      description={t("setup.addClassHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button loading={m.isPending} disabled={!name.trim() || !names.length} onClick={() => m.mutate()}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {m.error ? <Alert tone="danger">{setupError(m.error)}</Alert> : null}
        <Field label={t("setup.className")} hint={t("setup.classNameHint")} required>
          {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("setup.sections")} hint={t("setup.sectionsHint")} required>
          {(p) => <Input {...p} value={sections} onChange={(e) => setSections(e.target.value)} />}
        </Field>
        <label className="flex items-start gap-3">
          <input
            type="checkbox"
            className="mt-1 h-5 w-5"
            checked={graduating}
            onChange={(e) => setGraduating(e.target.checked)}
          />
          <span>
            <span className="font-semibold">{t("setup.lastClass")}</span>
            <span className="block text-sm text-ink-soft">{t("setup.lastClassHint")}</span>
          </span>
        </label>
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ one class: sections, subjects, teachers

type ClassTab = "sections" | "subjects" | "teachers";

export function ClassSetupPage() {
  const { id = "" } = useParams();
  const levels = useLevels();
  const level = levels.data?.data.find((l) => l.classes.some((c) => c.id === id));
  const cls = level?.classes.find((c) => c.id === id);
  const [tab, setTab] = useState<ClassTab>("subjects");
  const back = (
    <Link
      to="/setup/levels"
      className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-action hover:underline"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("nav.levelsClasses")}
    </Link>
  );
  if (levels.isLoading) return <Skeleton className="h-64" />;
  if (levels.error) return <ErrorState error={levels.error} />;
  if (!cls || !level)
    return (
      <>
        <PageHeader title={t("nav.levelsClasses")} back={back} />
        <Card>
          <EmptyState title={t("error.NOT_FOUND")} />
        </Card>
      </>
    );
  return (
    <>
      <PageHeader
        back={back}
        title={cls.name}
        help={`${level.name}${cls.isGraduating ? ` · ${t("setup.lastClass")}` : ""}`}
        action={<ClassActions cls={cls} />}
      />
      <Tabs
        tabs={[
          { key: "subjects", label: t("nav.subjects") },
          { key: "teachers", label: t("setup.teachers") },
          { key: "sections", label: t("setup.sections") },
        ]}
        value={tab}
        onChange={setTab}
      >
        {tab === "sections" ? <SectionsTab cls={cls} /> : null}
        {tab === "subjects" ? <ClassSubjectsTab classId={cls.id} /> : null}
        {tab === "teachers" ? <TeachersTab cls={cls} /> : null}
      </Tabs>
    </>
  );
}

type Cls = Level["classes"][number];

function ClassActions({ cls }: { cls: Cls }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [archive, setArchive] = useState(false);
  const [name, setName] = useState(cls.name);
  const [graduating, setGraduating] = useState(cls.isGraduating);
  const levels = useLevels();
  const allClasses = (levels.data?.data ?? []).flatMap((l) =>
    l.classes.map((c) => ({ ...c, level: l.name })),
  );
  const [nextClassId, setNextClassId] = useState<string>(cls.nextClassId ?? "");
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/classes/${cls.id}`, {
        name,
        isGraduating: graduating,
        nextClassId: graduating ? null : nextClassId || null,
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["levels"] });
      setEdit(false);
    },
  });
  const arch = useMutation({
    mutationFn: () => api.post(`/classes/${cls.id}/archive`),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["levels"] });
      window.history.back();
    },
    onError: (e) => {
      setArchive(false);
      toast("danger", setupError(e));
    },
  });
  return (
    <div className="flex gap-2">
      <Button
        variant="secondary"
        icon={<Pencil className="h-4 w-4" aria-hidden />}
        onClick={() => setEdit(true)}
      >
        {t("action.change")}
      </Button>
      <Button
        variant="ghost"
        icon={<Archive className="h-4 w-4" aria-hidden />}
        onClick={() => setArchive(true)}
      >
        {t("setup.stopUsing")}
      </Button>
      <Dialog
        open={edit}
        onOpenChange={setEdit}
        title={t("action.change")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(false)}>
              {t("action.cancel")}
            </Button>
            <Button loading={save.isPending} disabled={!name.trim()} onClick={() => save.mutate()}>
              {t("action.save")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {save.error ? <Alert tone="danger">{setupError(save.error)}</Alert> : null}
          <Field label={t("setup.className")} required>
            {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
          <label className="flex items-start gap-3">
            <input
              type="checkbox"
              className="mt-1 h-5 w-5"
              checked={graduating}
              onChange={(e) => setGraduating(e.target.checked)}
            />
            <span>
              <span className="font-semibold">{t("setup.lastClass")}</span>
              <span className="block text-sm text-ink-soft">{t("setup.lastClassHint")}</span>
            </span>
          </label>
          {!graduating ? (
            <Field label={t("setup.nextClass")} hint={t("setup.nextClassHint")}>
              {(p) => (
                <Select {...p} value={nextClassId} onChange={(e) => setNextClassId(e.target.value)}>
                  <option value="">{t("setup.nobody")}</option>
                  {allClasses
                    .filter((c) => c.id !== cls.id)
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name} ({c.level})
                      </option>
                    ))}
                </Select>
              )}
            </Field>
          ) : null}
        </div>
      </Dialog>
      <ConfirmDialog
        open={archive}
        onOpenChange={setArchive}
        message={t("setup.stopUsingClass", { name: cls.name })}
        confirmLabel={t("setup.stopUsing")}
        loading={arch.isPending}
        onConfirm={() => arch.mutate()}
      />
    </div>
  );
}

function SectionsTab({ cls }: { cls: Cls }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["levels"] });
  const add = useMutation({
    mutationFn: () => api.post("/sections", { classId: cls.id, name }),
    onSuccess: async () => {
      setName("");
      toast("success", t("toast.saved"));
      await refresh();
    },
    onError: (e) => toast("danger", setupError(e)),
  });
  const arch = useMutation({
    mutationFn: (id: string) => api.post(`/sections/${id}/archive`),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await refresh();
    },
    onError: (e) => toast("danger", setupError(e)),
  });
  return (
    <Card>
      <CardHeader title={t("setup.sections")} description={t("setup.sectionsHelp")} />
      <ul className="divide-y divide-surface-line">
        {cls.sections.map((s) => (
          <li key={s.id} className="flex items-center justify-between px-5 py-3">
            <span className="font-semibold">{s.label}</span>
            {cls.sections.length > 1 ? (
              <Button
                size="sm"
                variant="ghost"
                loading={arch.isPending && arch.variables === s.id}
                onClick={() => arch.mutate(s.id)}
              >
                {t("setup.stopUsing")}
              </Button>
            ) : null}
          </li>
        ))}
      </ul>
      <CardBody className="flex items-end gap-3 border-t border-surface-line">
        <Field label={t("setup.newSection")} hint={t("setup.newSectionHint")}>
          {(p) => (
            <Input {...p} className="max-w-[8rem]" value={name} onChange={(e) => setName(e.target.value)} />
          )}
        </Field>
        <Button
          icon={<Plus className="h-4 w-4" aria-hidden />}
          disabled={!name.trim()}
          loading={add.isPending}
          onClick={() => add.mutate()}
        >
          {t("setup.addSection")}
        </Button>
      </CardBody>
    </Card>
  );
}

interface ClassSubject {
  subjectId: string;
  code: string;
  name: string;
  isCore: boolean;
}

function ClassSubjectsTab({ classId }: { classId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const all = useSubjects();
  const q = useQuery({
    queryKey: ["class-subjects", classId],
    queryFn: () => api.get<{ gradingKind: string; data: ClassSubject[] }>(`/classes/${classId}/subjects`),
  });
  const [list, setList] = useState<ClassSubject[] | null>(null);
  useEffect(() => {
    if (q.data) setList(q.data.data);
  }, [q.data]);
  const save = useMutation({
    mutationFn: () =>
      api.put(`/classes/${classId}/subjects`, {
        subjects: list!.map((s) => ({ subjectId: s.subjectId, isCore: s.isCore })),
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["class-subjects", classId] });
    },
    onError: (e) => toast("danger", setupError(e)),
  });
  if (q.isLoading || !list) return <Skeleton className="h-40" />;
  if (q.error) return <ErrorState error={q.error} />;
  const kind = q.data!.gradingKind === "rating" ? "skill_area" : "subject";
  const available = (all.data?.data ?? []).filter(
    (s) => s.kind === kind && !list.some((x) => x.subjectId === s.id),
  );
  const move = (i: number, d: -1 | 1) =>
    setList((l) => {
      const n = [...l!];
      [n[i], n[i + d]] = [n[i + d]!, n[i]!];
      return n;
    });
  const dirty = JSON.stringify(list) !== JSON.stringify(q.data!.data);
  return (
    <Card>
      <CardHeader
        title={t("setup.classSubjects")}
        description={t("setup.classSubjectsHelp")}
        action={
          <Button
            icon={<Save className="h-4 w-4" aria-hidden />}
            disabled={!dirty}
            loading={save.isPending}
            onClick={() => save.mutate()}
          >
            {t("action.save")}
          </Button>
        }
      />
      {list.length === 0 ? (
        <EmptyState title={t("setup.noClassSubjects")} />
      ) : (
        <ol className="divide-y divide-surface-line">
          {list.map((s, i) => (
            <li key={s.subjectId} className="flex flex-wrap items-center justify-between gap-3 px-5 py-3">
              <span>
                <span className="mr-2 text-sm text-ink-soft">{i + 1}.</span>
                <span className="font-semibold">{s.name}</span>
                <span className="ml-2 font-mono text-xs text-ink-soft">{s.code}</span>
              </span>
              <span className="flex items-center gap-2">
                <label className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={s.isCore}
                    onChange={(e) =>
                      setList((l) =>
                        l!.map((x) => (x.subjectId === s.subjectId ? { ...x, isCore: e.target.checked } : x)),
                      )
                    }
                  />
                  {t("setup.core")}
                </label>
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t("setup.moveUp")}
                  disabled={i === 0}
                  icon={<ArrowUp className="h-4 w-4" aria-hidden />}
                  onClick={() => move(i, -1)}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  aria-label={t("setup.moveDown")}
                  disabled={i === list.length - 1}
                  icon={<ArrowDown className="h-4 w-4" aria-hidden />}
                  onClick={() => move(i, 1)}
                />
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => setList((l) => l!.filter((x) => x.subjectId !== s.subjectId))}
                >
                  {t("setup.remove")}
                </Button>
              </span>
            </li>
          ))}
        </ol>
      )}
      <CardBody className="border-t border-surface-line">
        <Field
          label={t("setup.addSubjectToClass")}
          hint={available.length ? undefined : t("setup.allSubjectsAdded")}
        >
          {(p) => (
            <Select
              {...p}
              value=""
              disabled={!available.length}
              onChange={(e) => {
                const s = available.find((x) => x.id === e.target.value);
                if (s) setList((l) => [...l!, { subjectId: s.id, code: s.code, name: s.name, isCore: true }]);
              }}
            >
              <option value="">{t("form.choose")}</option>
              {available.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </CardBody>
    </Card>
  );
}

interface SectionTeachers {
  yearName: string;
  classTeacherMembershipId: string | null;
  subjects: { subjectId: string; code: string; name: string; membershipId: string | null }[];
  candidates: { membershipId: string; name: string }[];
}

function TeachersTab({ cls }: { cls: Cls }) {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const [sectionId, setSectionId] = useState(cls.sections[0]?.id ?? "");
  const q = useQuery({
    queryKey: ["section-teachers", sectionId],
    queryFn: () => api.get<SectionTeachers>(`/sections/${sectionId}/teachers`),
    enabled: !!sectionId,
  });
  const [draft, setDraft] = useState<{ classTeacher: string; subjects: Record<string, string> } | null>(null);
  useEffect(() => {
    if (q.data)
      setDraft({
        classTeacher: q.data.classTeacherMembershipId ?? "",
        subjects: Object.fromEntries(q.data.subjects.map((s) => [s.subjectId, s.membershipId ?? ""])),
      });
  }, [q.data]);
  const save = useMutation({
    mutationFn: () =>
      api.put(`/sections/${sectionId}/teachers`, {
        classTeacherMembershipId: draft!.classTeacher || null,
        subjects: Object.entries(draft!.subjects).map(([subjectId, m]) => ({
          subjectId,
          membershipId: m || null,
        })),
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["section-teachers", sectionId] });
    },
    onError: (e) => toast("danger", setupError(e)),
  });
  const edit = can("academic.setup");
  return (
    <Card>
      <CardHeader
        title={t("setup.teachers")}
        description={q.data ? t("setup.teachersHelp", { year: q.data.yearName }) : undefined}
        action={
          edit ? (
            <Button
              icon={<Save className="h-4 w-4" aria-hidden />}
              disabled={!draft}
              loading={save.isPending}
              onClick={() => save.mutate()}
            >
              {t("action.save")}
            </Button>
          ) : null
        }
      />
      <CardBody className="space-y-4">
        {cls.sections.length > 1 ? (
          <Field label={t("setup.section")}>
            {(p) => (
              <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                {cls.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null}
        {q.isLoading || !draft ? (
          <Skeleton className="h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} />
        ) : (
          <>
            {!q.data!.candidates.length ? <Alert tone="warning">{t("setup.noTeachers")}</Alert> : null}
            <Field label={t("setup.classTeacher")} hint={t("setup.classTeacherHint")}>
              {(p) => (
                <Select
                  {...p}
                  disabled={!edit}
                  value={draft.classTeacher}
                  onChange={(e) => setDraft({ ...draft, classTeacher: e.target.value })}
                >
                  <option value="">{t("setup.nobody")}</option>
                  {q.data!.candidates.map((c) => (
                    <option key={c.membershipId} value={c.membershipId}>
                      {c.name}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            {q.data!.subjects.length === 0 ? (
              <Alert tone="info">{t("setup.addSubjectsFirst")}</Alert>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2">
                {q.data!.subjects.map((s) => (
                  <Field key={s.subjectId} label={s.name}>
                    {(p) => (
                      <Select
                        {...p}
                        disabled={!edit}
                        value={draft.subjects[s.subjectId] ?? ""}
                        onChange={(e) =>
                          setDraft({
                            ...draft,
                            subjects: { ...draft.subjects, [s.subjectId]: e.target.value },
                          })
                        }
                      >
                        <option value="">{t("setup.nobody")}</option>
                        {q.data!.candidates.map((c) => (
                          <option key={c.membershipId} value={c.membershipId}>
                            {c.name}
                          </option>
                        ))}
                      </Select>
                    )}
                  </Field>
                ))}
              </div>
            )}
            <p className="text-sm text-ink-soft">{t("setup.reassignNote")}</p>
          </>
        )}
      </CardBody>
    </Card>
  );
}

// ------------------------------------------------------------------ subjects list actions

export function AddSubjectDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [name, setName] = useState("");
  const [code, setCode] = useState("");
  const [kind, setKind] = useState<"subject" | "skill_area">("subject");
  const m = useMutation({
    mutationFn: () => api.post("/subjects", { name, code, kind }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["subjects"] });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("setup.addSubject")}
      description={t("setup.addSubjectHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            loading={m.isPending}
            disabled={name.trim().length < 2 || code.trim().length < 2}
            onClick={() => m.mutate()}
          >
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {m.error ? <Alert tone="danger">{setupError(m.error)}</Alert> : null}
        <Field label={t("subjects.name")} required>
          {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("subjects.code")} hint={t("setup.codeHint")} required>
          {(p) => (
            <Input
              {...p}
              className="max-w-[10rem] font-mono uppercase"
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
            />
          )}
        </Field>
        <Field label={t("subjects.kind")}>
          {(p) => (
            <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as "subject" | "skill_area")}>
              <option value="subject">{t("levels.numbers")}</option>
              <option value="skill_area">{t("levels.ratings")}</option>
            </Select>
          )}
        </Field>
      </div>
    </Dialog>
  );
}

export function SubjectRowActions({ subject }: { subject: { id: string; name: string } }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [edit, setEdit] = useState(false);
  const [name, setName] = useState(subject.name);
  const save = useMutation({
    mutationFn: () => api.patch(`/subjects/${subject.id}`, { name }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["subjects"] });
      setEdit(false);
    },
  });
  const arch = useMutation({
    mutationFn: () => api.post(`/subjects/${subject.id}/archive`),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["subjects"] });
    },
    onError: (e) => toast("danger", setupError(e)),
  });
  return (
    <span className="flex gap-1">
      <Button
        size="sm"
        variant="ghost"
        icon={<Pencil className="h-4 w-4" aria-hidden />}
        onClick={() => setEdit(true)}
      >
        {t("action.change")}
      </Button>
      <Button size="sm" variant="ghost" loading={arch.isPending} onClick={() => arch.mutate()}>
        {t("setup.stopUsing")}
      </Button>
      <Dialog
        open={edit}
        onOpenChange={setEdit}
        title={t("action.change")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEdit(false)}>
              {t("action.cancel")}
            </Button>
            <Button loading={save.isPending} disabled={name.trim().length < 2} onClick={() => save.mutate()}>
              {t("action.save")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {save.error ? <Alert tone="danger">{setupError(save.error)}</Alert> : null}
          <Field label={t("subjects.name")} hint={t("setup.renameSubjectHint")} required>
            {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
          </Field>
        </div>
      </Dialog>
    </span>
  );
}
