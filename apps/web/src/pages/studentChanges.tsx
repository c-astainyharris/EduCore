// Changing a student's details, parents and class (STU-07..12). Used on the student profile page.
import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { ArrowRightLeft, DoorOpen, Pencil, Star, Trash2, UserPlus, UserRoundCheck } from "lucide-react";
import { formatMoney, isWordKey, LEAVE_KINDS, type LeaveKind } from "@educore/shared";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useLevels } from "./setup";
import type { ParentLink } from "./students";

const today = () => new Date().toISOString().slice(0, 10);
/** Plain words for "cannot be done" answers, using the server's reason when there is one. */
const errorText = (e: unknown) => {
  if (!isApiError(e)) return t("error.INTERNAL");
  const key = `students.err_${String(e.details?.reason ?? "")}`;
  return isWordKey(key) ? t(key as never) : e.message;
};
/** Field messages from the server, so each one shows under its own box. */
const fieldError = (e: unknown, field: string): string | undefined =>
  isApiError(e) ? (e.fields?.[field] as string | undefined) : undefined;

export interface HistoryRow {
  id: string;
  yearName: string;
  sectionId: string;
  classId: string;
  className: string;
  sectionName: string;
  status: string;
  startsOn: string;
  endsOn: string | null;
  endReason: string | null;
}

export interface StudentForChange {
  id: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth?: string;
  sex?: string;
  nationality?: string | null;
  status?: string;
  leftOn?: string | null;
  enrollmentId?: string | null;
  sectionId?: string | null;
  classLabel: string | null;
  history?: HistoryRow[];
}

function useRefresh(studentId: string) {
  const qc = useQueryClient();
  return async () => {
    await qc.invalidateQueries({ queryKey: ["student", studentId] });
    await qc.invalidateQueries({ queryKey: ["students"] });
  };
}

/** Classes grouped by level, for choosing where a student goes. */
function SectionSelect({
  value,
  onChange,
  exclude,
  ...p
}: { value: string; onChange: (v: string) => void; exclude?: string | null } & Record<string, unknown>) {
  const levels = useLevels();
  return (
    <Select {...p} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">{t("form.choose")}</option>
      {(levels.data?.data ?? []).map((l) => (
        <optgroup key={l.id} label={l.name}>
          {l.classes.flatMap((c) =>
            c.sections
              .filter((s) => s.id !== exclude)
              .map((s) => (
                <option key={s.id} value={s.id} data-class={c.id}>
                  {s.label}
                </option>
              )),
          )}
        </optgroup>
      ))}
    </Select>
  );
}

function useClassOf() {
  const levels = useLevels();
  return (sectionId: string | null | undefined) =>
    (levels.data?.data ?? [])
      .flatMap((l) => l.classes)
      .find((c) => c.sections.some((s) => s.id === sectionId))?.id;
}

// ------------------------------------------------------------------ details

export function EditStudentButton({ student: s }: { student: StudentForChange }) {
  const [open, setOpen] = useState(false);
  const { can } = useSession();
  if (!can("student.write") || !s.dateOfBirth) return null;
  return (
    <>
      <Button
        size="sm"
        variant="secondary"
        icon={<Pencil className="h-4 w-4" aria-hidden />}
        onClick={() => setOpen(true)}
      >
        {t("students.changeDetails")}
      </Button>
      {open ? <EditStudentDialog student={s} onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function EditStudentDialog({ student: s, onClose }: { student: StudentForChange; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefresh(s.id);
  const [form, setForm] = useState({
    firstName: s.firstName,
    middleName: s.middleName ?? "",
    lastName: s.lastName,
    dateOfBirth: s.dateOfBirth ?? "",
    sex: s.sex ?? "female",
    nationality: s.nationality ?? "",
    reason: "",
  });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });
  const legalChanged =
    form.firstName.trim() !== s.firstName ||
    form.middleName.trim() !== (s.middleName ?? "") ||
    form.lastName.trim() !== s.lastName ||
    form.dateOfBirth !== s.dateOfBirth;
  const save = useMutation({
    mutationFn: () =>
      api.patch(`/students/${s.id}`, {
        firstName: form.firstName,
        middleName: form.middleName.trim() || null,
        lastName: form.lastName,
        dateOfBirth: form.dateOfBirth,
        sex: form.sex,
        nationality: form.nationality.trim() || null,
        ...(legalChanged ? { reason: form.reason } : {}),
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await refresh();
      onClose();
    },
  });
  const ready =
    form.firstName.trim() &&
    form.lastName.trim() &&
    form.dateOfBirth &&
    (!legalChanged || form.reason.trim().length >= 10);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("students.changeDetails")}
      description={t("students.changeDetailsHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button loading={save.isPending} disabled={!ready} onClick={() => save.mutate()}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label={t("form.firstName")} required error={fieldError(save.error, "firstName")}>
            {(p) => <Input {...p} value={form.firstName} onChange={set("firstName")} />}
          </Field>
          <Field label={t("form.middleName")}>
            {(p) => <Input {...p} value={form.middleName} onChange={set("middleName")} />}
          </Field>
          <Field label={t("form.lastName")} required error={fieldError(save.error, "lastName")}>
            {(p) => <Input {...p} value={form.lastName} onChange={set("lastName")} />}
          </Field>
          <Field label={t("form.dateOfBirth")} required error={fieldError(save.error, "dateOfBirth")}>
            {(p) => <Input {...p} type="date" value={form.dateOfBirth} onChange={set("dateOfBirth")} />}
          </Field>
          <Field label={t("form.sex")} required>
            {(p) => (
              <Select {...p} value={form.sex} onChange={set("sex")}>
                <option value="female">{t("form.sexFemale")}</option>
                <option value="male">{t("form.sexMale")}</option>
              </Select>
            )}
          </Field>
          <Field label={t("form.nationality")}>
            {(p) => <Input {...p} value={form.nationality} onChange={set("nationality")} />}
          </Field>
        </div>
        {legalChanged ? (
          <Field
            label={t("students.whyLegalChange")}
            hint={t("form.reasonHint")}
            required
            error={fieldError(save.error, "reason")}
          >
            {(p) => <Textarea {...p} value={form.reason} onChange={set("reason")} />}
          </Field>
        ) : null}
        {isApiError(save.error) && !save.error.fields ? (
          <Alert tone="danger">{errorText(save.error)}</Alert>
        ) : null}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ class

type ClassAction = "move" | "leave" | "enroll" | null;

export function ClassCard({ student: s }: { student: StudentForChange }) {
  const { can } = useSession();
  const [action, setAction] = useState<ClassAction>(null);
  const manage = can("enrollment.manage");
  const canReturn = s.status !== "deceased" && s.status !== "graduated";
  return (
    <Card>
      <CardHeader
        title={t("students.classThisYear")}
        description={
          s.enrollmentId
            ? s.classLabel
            : s.leftOn
              ? t("students.leftOn", { date: s.leftOn })
              : t("students.noClass")
        }
        action={
          manage ? (
            <div className="flex flex-wrap gap-2">
              {s.enrollmentId ? (
                <>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<ArrowRightLeft className="h-4 w-4" aria-hidden />}
                    onClick={() => setAction("move")}
                  >
                    {t("students.move")}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<DoorOpen className="h-4 w-4" aria-hidden />}
                    onClick={() => setAction("leave")}
                  >
                    {t("students.leaves")}
                  </Button>
                </>
              ) : canReturn ? (
                <Button
                  size="sm"
                  icon={<UserRoundCheck className="h-4 w-4" aria-hidden />}
                  onClick={() => setAction("enroll")}
                >
                  {s.leftOn ? t("students.comesBack") : t("students.putInClass")}
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />
      {s.history?.length ? (
        <CardBody className="border-t border-surface-line">
          <h3 className="mb-2 text-sm font-bold">{t("students.classHistory")}</h3>
          <ul className="space-y-1 text-sm">
            {s.history.map((h) => (
              <li key={h.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  <span className="font-semibold">
                    {h.className}
                    {h.sectionName !== "A" || h.endReason === "moved" ? h.sectionName : ""}
                  </span>
                  <span className="text-ink-soft"> · {h.yearName}</span>
                </span>
                <span className="text-ink-soft">
                  {h.startsOn} → {h.endsOn ?? t("students.now")}
                  {h.endReason ? ` · ${endWord(h.endReason)}` : ""}
                </span>
              </li>
            ))}
          </ul>
        </CardBody>
      ) : null}
      {action === "move" ? <MoveDialog student={s} onClose={() => setAction(null)} /> : null}
      {action === "leave" ? <LeaveDialog student={s} onClose={() => setAction(null)} /> : null}
      {action === "enroll" ? <EnrollDialog student={s} onClose={() => setAction(null)} /> : null}
    </Card>
  );
}

const endWord = (reason: string) =>
  reason === "moved"
    ? t("students.endMoved")
    : (LEAVE_KINDS as readonly string[]).includes(reason)
      ? t(`students.leave_${reason as LeaveKind}`)
      : reason;

function MoveDialog({ student: s, onClose }: { student: StudentForChange; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefresh(s.id);
  const classOf = useClassOf();
  const [sectionId, setSectionId] = useState("");
  const [on, setOn] = useState(today());
  const [reason, setReason] = useState("");
  const otherClass = !!sectionId && classOf(sectionId) !== classOf(s.sectionId);
  const move = useMutation({
    mutationFn: () =>
      api.post<{ correction: boolean }>(`/enrollments/${s.enrollmentId}/move`, {
        sectionId,
        on,
        ...(otherClass ? { reason } : {}),
      }),
    onSuccess: async (r) => {
      toast("success", r.correction ? t("students.placementFixed") : t("students.moved"));
      await refresh();
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("students.move")}
      description={t("students.moveHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            loading={move.isPending}
            disabled={!sectionId || !on || (otherClass && reason.trim().length < 10)}
            onClick={() => move.mutate()}
          >
            {t("students.move")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t("students.moveTo")} required error={fieldError(move.error, "sectionId")}>
          {(p) => <SectionSelect {...p} value={sectionId} onChange={setSectionId} exclude={s.sectionId} />}
        </Field>
        <Field
          label={t("students.fromDate")}
          hint={t("students.fromDateHint")}
          required
          error={fieldError(move.error, "on")}
        >
          {(p) => (
            <Input {...p} type="date" max={today()} value={on} onChange={(e) => setOn(e.target.value)} />
          )}
        </Field>
        {otherClass ? (
          <>
            <Alert tone="warning">{t("students.otherClassWarning")}</Alert>
            <Field
              label={t("students.whyOtherClass")}
              hint={t("form.reasonHint")}
              required
              error={fieldError(move.error, "reason")}
            >
              {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
            </Field>
          </>
        ) : null}
        {isApiError(move.error) && !move.error.fields ? (
          <Alert tone="danger">{errorText(move.error)}</Alert>
        ) : null}
      </div>
    </Dialog>
  );
}

function LeaveDialog({ student: s, onClose }: { student: StudentForChange; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefresh(s.id);
  const [kind, setKind] = useState<LeaveKind>("transferred");
  const [on, setOn] = useState(today());
  const [reason, setReason] = useState("");
  const [destination, setDestination] = useState("");
  const [owed, setOwed] = useState<{ USD: number; LRD: number } | null>(null);
  const end = useMutation({
    mutationFn: () =>
      api.post<{ owed: { USD: number; LRD: number } }>(`/enrollments/${s.enrollmentId}/end`, {
        kind,
        on,
        reason,
        ...(kind === "transferred" && destination.trim() ? { destinationSchool: destination.trim() } : {}),
      }),
    onSuccess: async (r) => {
      toast("success", t("toast.saved"));
      await refresh();
      if (r.owed.USD || r.owed.LRD) setOwed(r.owed);
      else onClose();
    },
  });
  if (owed)
    return (
      <Dialog
        open
        onOpenChange={(o) => !o && onClose()}
        title={t("students.stillOwes")}
        footer={<Button onClick={onClose}>{t("action.close")}</Button>}
      >
        <p>
          {t("students.stillOwesText", {
            amount: [
              owed.USD ? formatMoney({ amountMinor: owed.USD, currency: "USD" }) : "",
              owed.LRD ? formatMoney({ amountMinor: owed.LRD, currency: "LRD" }) : "",
            ]
              .filter(Boolean)
              .join(" + "),
          })}
        </p>
      </Dialog>
    );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("students.leaves")}
      description={t("students.leavesHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            variant="danger"
            loading={end.isPending}
            disabled={!on || reason.trim().length < 10}
            onClick={() => end.mutate()}
          >
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t("students.leaveKind")} required>
          {(p) => (
            <Select {...p} value={kind} onChange={(e) => setKind(e.target.value as LeaveKind)}>
              {LEAVE_KINDS.map((k) => (
                <option key={k} value={k}>
                  {t(`students.leave_${k}`)}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("students.leftDate")} required error={fieldError(end.error, "on")}>
          {(p) => (
            <Input {...p} type="date" max={today()} value={on} onChange={(e) => setOn(e.target.value)} />
          )}
        </Field>
        {kind === "transferred" ? (
          <Field label={t("students.destination")}>
            {(p) => <Input {...p} value={destination} onChange={(e) => setDestination(e.target.value)} />}
          </Field>
        ) : null}
        <Field
          label={t("students.leaveReason")}
          hint={t("form.reasonHint")}
          required
          error={fieldError(end.error, "reason")}
        >
          {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
        <Alert tone="info">{t("students.leaveKeeps")}</Alert>
        {isApiError(end.error) && !end.error.fields ? (
          <Alert tone="danger">{errorText(end.error)}</Alert>
        ) : null}
      </div>
    </Dialog>
  );
}

function EnrollDialog({ student: s, onClose }: { student: StudentForChange; onClose: () => void }) {
  const toast = useToast();
  const refresh = useRefresh(s.id);
  const [sectionId, setSectionId] = useState("");
  const [startsOn, setStartsOn] = useState(today());
  const enroll = useMutation({
    mutationFn: () => api.post(`/students/${s.id}/enrollments`, { sectionId, startsOn }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await refresh();
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={s.leftOn ? t("students.comesBack") : t("students.putInClass")}
      description={s.leftOn ? t("students.comesBackHelp") : undefined}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            loading={enroll.isPending}
            disabled={!sectionId || !startsOn}
            onClick={() => enroll.mutate()}
          >
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        <Field label={t("students.chooseSection")} required error={fieldError(enroll.error, "sectionId")}>
          {(p) => <SectionSelect {...p} value={sectionId} onChange={setSectionId} />}
        </Field>
        <Field label={t("students.startDate")} required error={fieldError(enroll.error, "startsOn")}>
          {(p) => (
            <Input
              {...p}
              type="date"
              max={today()}
              value={startsOn}
              onChange={(e) => setStartsOn(e.target.value)}
            />
          )}
        </Field>
        {isApiError(enroll.error) && !enroll.error.fields ? (
          <Alert tone="danger">{errorText(enroll.error)}</Alert>
        ) : null}
      </div>
    </Dialog>
  );
}

// ------------------------------------------------------------------ parents

export function AddParentButton({ studentId, count }: { studentId: string; count: number }) {
  const { can } = useSession();
  const toast = useToast();
  const refresh = useRefresh(studentId);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ fullName: "", relationship: "", phone: "", reason: "" });
  const set = (k: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm({ ...form, [k]: e.target.value });
  const add = useMutation({
    mutationFn: () =>
      api.post<{ reusedParent: boolean; name: string }>(`/students/${studentId}/guardians`, form),
    onSuccess: async (r) => {
      toast("success", r.reusedParent ? t("students.parentReused", { name: r.name }) : t("toast.saved"));
      await refresh();
      setOpen(false);
      setForm({ fullName: "", relationship: "", phone: "", reason: "" });
    },
  });
  if (!can("student.write") || count >= 4) return null;
  return (
    <>
      <Button size="sm" icon={<UserPlus className="h-4 w-4" aria-hidden />} onClick={() => setOpen(true)}>
        {t("students.addParent")}
      </Button>
      <Dialog
        open={open}
        onOpenChange={setOpen}
        title={t("students.addParent")}
        description={t("students.addParentHelp")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              {t("action.cancel")}
            </Button>
            <Button
              loading={add.isPending}
              disabled={
                form.fullName.trim().length < 2 ||
                form.relationship.trim().length < 2 ||
                !form.phone ||
                form.reason.trim().length < 10
              }
              onClick={() => add.mutate()}
            >
              {t("action.save")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t("form.parentName")} required error={fieldError(add.error, "fullName")}>
            {(p) => <Input {...p} value={form.fullName} onChange={set("fullName")} />}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("form.relationship")} hint={t("students.relationshipHint")} required>
              {(p) => <Input {...p} value={form.relationship} onChange={set("relationship")} />}
            </Field>
            <Field label={t("form.parentPhone")} required error={fieldError(add.error, "phone")}>
              {(p) => (
                <Input
                  {...p}
                  inputMode="tel"
                  placeholder="0770 123 456"
                  value={form.phone}
                  onChange={set("phone")}
                />
              )}
            </Field>
          </div>
          <Field
            label={t("students.whyAddParent")}
            hint={t("form.reasonHint")}
            required
            error={fieldError(add.error, "reason")}
          >
            {(p) => <Textarea {...p} value={form.reason} onChange={set("reason")} />}
          </Field>
          {isApiError(add.error) && !add.error.fields ? (
            <Alert tone="danger">{errorText(add.error)}</Alert>
          ) : null}
        </div>
      </Dialog>
    </>
  );
}

/** Change, remove, or make main contact: the buttons on one parent row. */
export function ParentChangeActions({ parent: p, studentId }: { parent: ParentLink; studentId: string }) {
  const { can } = useSession();
  const toast = useToast();
  const refresh = useRefresh(studentId);
  const [dialog, setDialog] = useState<"edit" | "remove" | null>(null);
  const [form, setForm] = useState({
    fullName: p.name,
    phone: p.phone,
    altPhone: p.altPhone ?? "",
    smsOptOut: !!p.smsOptOut,
    reason: "",
  });
  const [removeReason, setRemoveReason] = useState("");
  const phoneChanged = form.phone.replace(/\D/g, "").slice(-8) !== p.phone.replace(/\D/g, "").slice(-8);
  const save = useMutation({
    mutationFn: () =>
      api.patch<{ signInUnchanged: boolean }>(`/guardians/${p.guardianId}`, {
        fullName: form.fullName,
        ...(phoneChanged ? { phone: form.phone, reason: form.reason } : {}),
        altPhone: form.altPhone.trim() || null,
        smsOptOut: form.smsOptOut,
      }),
    onSuccess: async (r) => {
      toast("success", r.signInUnchanged ? t("students.savedSignInUnchanged") : t("toast.saved"));
      await refresh();
      setDialog(null);
    },
  });
  const remove = useMutation({
    mutationFn: () => api.post(`/guardian-links/${p.linkId}/revoke`, { reason: removeReason }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await refresh();
      setDialog(null);
    },
  });
  const main = useMutation({
    mutationFn: () => api.post(`/guardian-links/${p.linkId}/main-contact`),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await refresh();
    },
    onError: (e) => toast("danger", errorText(e)),
  });
  if (!p.linkId) return null;
  return (
    <>
      {can("student.write") ? (
        <Button
          size="sm"
          variant="ghost"
          icon={<Pencil className="h-4 w-4" aria-hidden />}
          onClick={() => setDialog("edit")}
        >
          {t("action.change")}
        </Button>
      ) : null}
      {can("student.write") && !p.isPrimary ? (
        <Button
          size="sm"
          variant="ghost"
          icon={<Star className="h-4 w-4" aria-hidden />}
          loading={main.isPending}
          onClick={() => main.mutate()}
        >
          {t("students.makeMainContact")}
        </Button>
      ) : null}
      {can("guardian.verify") ? (
        <Button
          size="sm"
          variant="ghost"
          icon={<Trash2 className="h-4 w-4" aria-hidden />}
          onClick={() => setDialog("remove")}
        >
          {t("students.removeParent")}
        </Button>
      ) : null}
      <Dialog
        open={dialog === "edit"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("students.changeParent")}
        description={t("students.changeParentHelp")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)}>
              {t("action.cancel")}
            </Button>
            <Button
              loading={save.isPending}
              disabled={
                form.fullName.trim().length < 2 ||
                !form.phone ||
                (phoneChanged && form.reason.trim().length < 10)
              }
              onClick={() => save.mutate()}
            >
              {t("action.save")}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label={t("form.parentName")} required error={fieldError(save.error, "fullName")}>
            {(fp) => (
              <Input
                {...fp}
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
              />
            )}
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label={t("form.parentPhone")} required error={fieldError(save.error, "phone")}>
              {(fp) => (
                <Input
                  {...fp}
                  inputMode="tel"
                  value={form.phone}
                  onChange={(e) => setForm({ ...form, phone: e.target.value })}
                />
              )}
            </Field>
            <Field label={t("students.altPhone")} error={fieldError(save.error, "altPhone")}>
              {(fp) => (
                <Input
                  {...fp}
                  inputMode="tel"
                  value={form.altPhone}
                  onChange={(e) => setForm({ ...form, altPhone: e.target.value })}
                />
              )}
            </Field>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={form.smsOptOut}
              onChange={(e) => setForm({ ...form, smsOptOut: e.target.checked })}
            />
            {t("students.noSms")}
          </label>
          {phoneChanged ? (
            <Field
              label={t("students.whyNewPhone")}
              hint={t("form.reasonHint")}
              required
              error={fieldError(save.error, "reason")}
            >
              {(fp) => (
                <Textarea
                  {...fp}
                  value={form.reason}
                  onChange={(e) => setForm({ ...form, reason: e.target.value })}
                />
              )}
            </Field>
          ) : null}
          {phoneChanged && p.hasAccount ? (
            <Alert tone="warning">{t("students.signInUnchanged")}</Alert>
          ) : null}
          {isApiError(save.error) && !save.error.fields ? (
            <Alert tone="danger">{errorText(save.error)}</Alert>
          ) : null}
        </div>
      </Dialog>
      <Dialog
        open={dialog === "remove"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={t("students.removeParent")}
        description={t("students.removeParentHelp")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setDialog(null)}>
              {t("action.cancel")}
            </Button>
            <Button
              variant="danger"
              loading={remove.isPending}
              disabled={removeReason.trim().length < 10}
              onClick={() => remove.mutate()}
            >
              {t("students.removeParent")}
            </Button>
          </>
        }
      >
        <Field
          label={t("students.whyRemoveParent")}
          hint={t("form.reasonHint")}
          required
          error={fieldError(remove.error, "reason")}
        >
          {(fp) => (
            <Textarea {...fp} value={removeReason} onChange={(e) => setRemoveReason(e.target.value)} />
          )}
        </Field>
        {isApiError(remove.error) && !remove.error.fields ? (
          <Alert tone="danger">{errorText(remove.error)}</Alert>
        ) : null}
      </Dialog>
    </>
  );
}
