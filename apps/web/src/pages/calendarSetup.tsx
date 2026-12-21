// Calendar set-up on a planned school year (SCH-07): add semesters, marking periods and days
// off, and lock a period so its grades close. Grading rules versions live on the Levels page.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { CalendarPlus, Lock, Plus } from "lucide-react";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { Button } from "@/components/ui/button";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { Alert } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";
import type { Year } from "./setup";

const errorText = (e: unknown) =>
  isApiError(e) ? (Object.values(e.fields ?? {})[0] ?? e.message) : t("error.INTERNAL");

function DateField({
  label,
  value,
  onChange,
  required,
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  required?: boolean;
}) {
  return (
    <Field label={label} required={required}>
      {(p) => <Input {...p} type="date" value={value} onChange={(e) => onChange(e.target.value)} />}
    </Field>
  );
}

function DialogFooter({
  onClose,
  onSave,
  pending,
  disabled,
}: {
  onClose: () => void;
  onSave: () => void;
  pending: boolean;
  disabled?: boolean;
}) {
  return (
    <>
      <Button variant="secondary" onClick={onClose}>
        {t("action.cancel")}
      </Button>
      <Button onClick={onSave} loading={pending} disabled={disabled}>
        {t("action.save")}
      </Button>
    </>
  );
}

export function AddSemesterButton({ year }: { year: Year }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        icon={<CalendarPlus className="h-4 w-4" aria-hidden />}
        onClick={() => setOpen(true)}
      >
        {t("calendar.addSemester")}
      </Button>
      {open ? <SemesterDialog year={year} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function SemesterDialog({ year, onClose }: { year: Year; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({
    name: "",
    startsOn: "",
    endsOn: "",
    examStartsOn: "",
    examEndsOn: "",
  });
  const save = useMutation({
    mutationFn: () =>
      api.post("/semesters", {
        yearId: year.id,
        name: f.name,
        startsOn: f.startsOn,
        endsOn: f.endsOn,
        ...(f.examStartsOn && f.examEndsOn ? { examStartsOn: f.examStartsOn, examEndsOn: f.examEndsOn } : {}),
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["years"] });
      onClose();
    },
  });
  const set = (k: keyof typeof f) => (v: string) => setF({ ...f, [k]: v });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("calendar.addSemester")}
      description={t("calendar.semesterHelp")}
      footer={
        <DialogFooter
          onClose={onClose}
          onSave={() => save.mutate()}
          pending={save.isPending}
          disabled={!f.name.trim() || !f.startsOn || !f.endsOn}
        />
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {save.error ? <Alert tone="danger">{errorText(save.error)}</Alert> : null}
        <Field label={t("newYear.name")} required>
          {(p) => <Input {...p} value={f.name} onChange={(e) => set("name")(e.target.value)} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <DateField label={t("newYear.starts")} value={f.startsOn} onChange={set("startsOn")} required />
          <DateField label={t("newYear.ends")} value={f.endsOn} onChange={set("endsOn")} required />
          <DateField label={t("newYear.examStarts")} value={f.examStartsOn} onChange={set("examStartsOn")} />
          <DateField label={t("newYear.examEnds")} value={f.examEndsOn} onChange={set("examEndsOn")} />
        </div>
      </form>
    </Dialog>
  );
}

export function AddPeriodButton({ semester }: { semester: Year["semesters"][number] }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="ghost"
        icon={<Plus className="h-4 w-4" aria-hidden />}
        onClick={() => setOpen(true)}
      >
        {t("calendar.addPeriod")}
      </Button>
      {open ? <PeriodDialog semester={semester} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function PeriodDialog({ semester, onClose }: { semester: Year["semesters"][number]; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ name: "", startsOn: "", endsOn: "" });
  const save = useMutation({
    mutationFn: () =>
      api.post("/marking-periods", {
        semesterId: semester.id,
        name: f.name,
        startsOn: f.startsOn,
        endsOn: f.endsOn,
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["years"] });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("calendar.addPeriod")}
      description={t("calendar.periodHelp", { semester: semester.name })}
      footer={
        <DialogFooter
          onClose={onClose}
          onSave={() => save.mutate()}
          pending={save.isPending}
          disabled={!f.name.trim() || !f.startsOn || !f.endsOn}
        />
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {save.error ? <Alert tone="danger">{errorText(save.error)}</Alert> : null}
        <Field label={t("newYear.name")} required>
          {(p) => <Input {...p} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <DateField
            label={t("newYear.starts")}
            value={f.startsOn}
            onChange={(v) => setF({ ...f, startsOn: v })}
            required
          />
          <DateField
            label={t("newYear.ends")}
            value={f.endsOn}
            onChange={(v) => setF({ ...f, endsOn: v })}
            required
          />
        </div>
      </form>
    </Dialog>
  );
}

export function AddDayOffButton({ year }: { year: Year }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        icon={<Plus className="h-4 w-4" aria-hidden />}
        onClick={() => setOpen(true)}
      >
        {t("newYear.addDayOff")}
      </Button>
      {open ? <DayOffDialog year={year} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function DayOffDialog({ year, onClose }: { year: Year; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [f, setF] = useState({ date: "", label: "" });
  const save = useMutation({
    mutationFn: () => api.post("/days-off", { yearId: year.id, date: f.date, label: f.label }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["years"] });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("newYear.addDayOff")}
      description={t("calendar.dayOffHelp")}
      footer={
        <DialogFooter
          onClose={onClose}
          onSave={() => save.mutate()}
          pending={save.isPending}
          disabled={!f.date || f.label.trim().length < 2}
        />
      }
    >
      <form
        className="space-y-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
      >
        {save.error ? <Alert tone="danger">{errorText(save.error)}</Alert> : null}
        <DateField
          label={t("newYear.date")}
          value={f.date}
          onChange={(v) => setF({ ...f, date: v })}
          required
        />
        <Field label={t("newYear.what")} required>
          {(p) => <Input {...p} value={f.label} onChange={(e) => setF({ ...f, label: e.target.value })} />}
        </Field>
      </form>
    </Dialog>
  );
}

export function LockPeriodButton({ period }: { period: Year["semesters"][number]["periods"][number] }) {
  const [open, setOpen] = useState(false);
  const qc = useQueryClient();
  const toast = useToast();
  const lock = useMutation({
    mutationFn: () => api.post(`/marking-periods/${period.id}/lock`),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["years"] });
      setOpen(false);
    },
  });
  return (
    <>
      <button
        type="button"
        className="rounded p-1 text-ink-soft hover:bg-surface-muted hover:text-warning"
        aria-label={`${t("calendar.lockPeriod")} · ${period.name}`}
        title={t("calendar.lockPeriod")}
        onClick={() => setOpen(true)}
      >
        <Lock className="h-4 w-4" aria-hidden />
      </button>
      <ConfirmDialog
        open={open}
        onOpenChange={setOpen}
        title={t("calendar.lockPeriod")}
        message={t("calendar.lockPeriodConfirm", { name: period.name })}
        confirmLabel={t("calendar.lockPeriod")}
        loading={lock.isPending}
        onConfirm={() => lock.mutate()}
      />
    </>
  );
}
