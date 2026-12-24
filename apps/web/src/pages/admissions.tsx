// Applications for admission (STU-02) and the documents kept for a student (STU-05).
// AdmissionForm is shared by the "add student" page and the edit dialog here.
import { useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useForm, useFieldArray } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileUp, Plus, UserPlus } from "lucide-react";
import { admissionCreateSchema, type AdmissionCreateInput } from "@educore/shared";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { DataTable } from "@/components/ui/table";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { Dialog } from "@/components/ui/dialog";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { useLevels } from "./setup";

const rowName = (r: { firstName: string; middleName?: string | null; lastName: string }) =>
  [r.firstName, r.middleName, r.lastName].filter(Boolean).join(" ");

export interface AdmissionRow {
  id: string;
  status: "draft" | "submitted" | "incomplete" | "approved" | "rejected";
  reason: string | null;
  studentId: string | null;
  firstName: string;
  middleName: string | null;
  lastName: string;
  dateOfBirth: string | null;
  className: string;
  guardianCount: number;
  createdAt: string;
  applicant?: AdmissionCreateInput;
}

const STATUSES = ["", "submitted", "incomplete", "draft", "approved", "rejected"] as const;

/** The applicant details and guardians form, shared by add and edit (STU-02). */
export function AdmissionForm({
  initial,
  onSubmit,
  submitLabel,
  pending = false,
  error,
}: {
  initial?: AdmissionCreateInput;
  onSubmit: (v: AdmissionCreateInput) => void;
  submitLabel: string;
  pending?: boolean;
  error?: unknown;
}) {
  const levels = useLevels();
  const form = useForm<AdmissionCreateInput>({
    resolver: zodResolver(admissionCreateSchema),
    defaultValues: initial ?? {
      firstName: "",
      lastName: "",
      dateOfBirth: "",
      sex: "female",
      appliedClassId: "",
      guardians: [{ fullName: "", relationship: "", phone: "+231" }],
    },
  });
  const guardians = useFieldArray({ control: form.control, name: "guardians" });
  const { errors } = form.formState;
  return (
    <form
      onSubmit={form.handleSubmit((v) =>
        onSubmit({
          ...v,
          middleName: v.middleName || undefined,
          nationality: v.nationality || undefined,
          previousSchool: v.previousSchool || undefined,
        }),
      )}
      className="space-y-5"
      noValidate
    >
      {error ? <Alert tone="danger">{isApiError(error) ? error.message : t("error.INTERNAL")}</Alert> : null}
      <Card>
        <CardHeader title={t("students.details")} />
        <CardBody className="grid gap-4 sm:grid-cols-3">
          <Field label={t("form.firstName")} required error={errors.firstName?.message}>
            {(p) => <Input {...p} {...form.register("firstName")} />}
          </Field>
          <Field label={t("form.middleName")} error={errors.middleName?.message}>
            {(p) => <Input {...p} {...form.register("middleName")} />}
          </Field>
          <Field label={t("form.lastName")} required error={errors.lastName?.message}>
            {(p) => <Input {...p} {...form.register("lastName")} />}
          </Field>
          <Field label={t("form.dateOfBirth")} required error={errors.dateOfBirth?.message}>
            {(p) => <Input {...p} type="date" {...form.register("dateOfBirth")} />}
          </Field>
          <Field label={t("form.sex")} required>
            {(p) => (
              <Select {...p} {...form.register("sex")}>
                <option value="female">{t("form.sexFemale")}</option>
                <option value="male">{t("form.sexMale")}</option>
              </Select>
            )}
          </Field>
          <Field
            label={t("form.class")}
            required
            error={errors.appliedClassId ? t("form.required") : undefined}
          >
            {(p) => (
              <Select {...p} {...form.register("appliedClassId")}>
                <option value="">{t("form.choose")}</option>
                {(levels.data?.data ?? []).map((l) => (
                  <optgroup key={l.id} label={l.name}>
                    {l.classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("form.nationality")}>
            {(p) => <Input {...p} {...form.register("nationality")} placeholder="Liberian" />}
          </Field>
          <Field label={t("form.previousSchool")}>
            {(p) => <Input {...p} {...form.register("previousSchool")} />}
          </Field>
        </CardBody>
      </Card>
      <Card>
        <CardHeader
          title={t("students.parents")}
          description={t("students.parentsHelp")}
          action={
            guardians.fields.length < 2 ? (
              <Button
                type="button"
                variant="secondary"
                size="sm"
                icon={<Plus className="h-4 w-4" aria-hidden />}
                onClick={() => guardians.append({ fullName: "", relationship: "", phone: "+231" })}
              >
                {t("students.addParent")}
              </Button>
            ) : null
          }
        />
        <CardBody className="space-y-5">
          {guardians.fields.map((g, i) => (
            <div key={g.id} className="grid gap-4 sm:grid-cols-3">
              <Field label={t("form.parentName")} required error={errors.guardians?.[i]?.fullName?.message}>
                {(p) => <Input {...p} {...form.register(`guardians.${i}.fullName`)} />}
              </Field>
              <Field
                label={t("form.relationship")}
                required
                error={errors.guardians?.[i]?.relationship?.message}
              >
                {(p) => (
                  <Input
                    {...p}
                    placeholder={t("students.relationshipHint")}
                    {...form.register(`guardians.${i}.relationship`)}
                  />
                )}
              </Field>
              <Field
                label={t("form.parentPhone")}
                required
                hint={t("auth.phoneOrEmailHint")}
                error={errors.guardians?.[i]?.phone?.message}
              >
                {(p) => <Input {...p} inputMode="tel" {...form.register(`guardians.${i}.phone`)} />}
              </Field>
            </div>
          ))}
        </CardBody>
      </Card>
      <div className="flex justify-end">
        <Button type="submit" size="lg" loading={pending}>
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

export function AdmissionsPage() {
  const [status, setStatus] = useState<(typeof STATUSES)[number]>("");
  const [open, setOpen] = useState<AdmissionRow | null>(null);
  const [dialog, setDialog] = useState<AdmissionDialogKind | null>(null);
  const list = useQuery({
    queryKey: ["admissions", status],
    queryFn: () =>
      api.get<{ data: AdmissionRow[] }>(`/admissions?limit=200${status ? `&status=${status}` : ""}`),
  });
  return (
    <>
      <PageHeader
        title={t("nav.admissions")}
        help={t("help.admissions")}
        action={
          <Button asChild>
            <Link to="/students/new">
              <UserPlus className="h-5 w-5" aria-hidden />
              {t("action.newApplication")}
            </Link>
          </Button>
        }
      />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-surface-line p-4">
          <Select
            aria-label={t("status.label")}
            className="w-56"
            value={status}
            onChange={(e) => setStatus(e.target.value as (typeof STATUSES)[number])}
          >
            {STATUSES.map((s) => (
              <option key={s} value={s}>
                {s ? t(`status.${s}` as never) : t("admissions.allStatuses")}
              </option>
            ))}
          </Select>
        </div>
        {list.isLoading ? (
          <div className="space-y-2 p-4">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.data!.data.length === 0 ? (
          <EmptyState title={t("empty.admissions")} />
        ) : (
          <DataTable
            rows={list.data!.data}
            rowKey={(r) => r.id}
            onRowClick={(r) => setOpen(r)}
            mobileTitle={(r) => rowName(r)}
            columns={[
              {
                key: "name",
                header: t("students.name"),
                cell: (r) => <span className="font-semibold">{rowName(r)}</span>,
              },
              {
                key: "class",
                header: t("form.class"),
                cell: (r) => r.className || "—",
                hideOnMobile: true,
              },
              {
                key: "guardians",
                header: t("students.parents"),
                cell: (r) => r.guardianCount,
                hideOnMobile: true,
              },
              {
                key: "status",
                header: t("status.label"),
                cell: (r) => <StatusBadge status={r.status} />,
              },
            ]}
          />
        )}
      </Card>
      {open ? (
        <AdmissionDialog
          row={open}
          onClose={() => setOpen(null)}
          onAction={(d) => {
            setOpen(null);
            setDialog(d);
          }}
        />
      ) : null}
      {dialog?.kind === "reason" && open ? (
        <ReasonDialog
          row={open}
          mode={dialog.mode}
          onClose={() => setDialog(null)}
          onDone={() => {
            setDialog(null);
            setOpen(null);
          }}
        />
      ) : null}
      {dialog?.kind === "approve" && open ? (
        <ApproveDialog row={open} onClose={() => setDialog(null)} />
      ) : null}
      {dialog?.kind === "edit" && open?.applicant ? (
        <EditDialog row={open} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}

type AdmissionDialogKind =
  { kind: "reason"; mode: "incomplete" | "reject" } | { kind: "approve" } | { kind: "edit" };

/** One application: its details, its state and the actions still open to it (STU-02). */
function AdmissionDialog({
  row,
  onClose,
  onAction,
}: {
  row: AdmissionRow;
  onClose: () => void;
  onAction: (d: AdmissionDialogKind) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const submit = useMutation({
    mutationFn: () => api.post(`/admissions/${row.id}/submit`),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["admissions"] });
      onClose();
    },
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  const open = (d: AdmissionDialogKind) => {
    onClose();
    onAction(d);
  };
  const decided = row.status === "approved" || row.status === "rejected";
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={rowName(row)}
      description={`${row.className || "—"} · ${row.createdAt.slice(0, 10)}`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.close")}
          </Button>
          {row.status === "approved" && row.studentId ? (
            <Button asChild variant="success">
              <Link to={`/students/${row.studentId}`}>{t("action.viewStudent")}</Link>
            </Button>
          ) : null}
          {!decided ? (
            <Button variant="secondary" onClick={() => open({ kind: "edit" })}>
              {t("action.change")}
            </Button>
          ) : null}
          {row.status === "draft" || row.status === "incomplete" ? (
            <Button loading={submit.isPending} onClick={() => submit.mutate()}>
              {t("admissions.submit")}
            </Button>
          ) : null}
          {row.status === "submitted" ? (
            <>
              <Button variant="secondary" onClick={() => open({ kind: "reason", mode: "incomplete" })}>
                {t("admissions.askInfo")}
              </Button>
              <Button variant="danger" onClick={() => open({ kind: "reason", mode: "reject" })}>
                {t("action.reject")}
              </Button>
              <Button variant="success" onClick={() => open({ kind: "approve" })}>
                {t("action.approve")}
              </Button>
            </>
          ) : null}
          {row.status === "draft" || row.status === "incomplete" ? (
            <Button variant="danger" onClick={() => open({ kind: "reason", mode: "reject" })}>
              {t("action.reject")}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <StatusBadge status={row.status} />
          {row.guardianCount ? (
            <Badge variant="neutral">
              {row.guardianCount} {t("students.parents")}
            </Badge>
          ) : null}
        </div>
        {row.reason ? (
          <Alert tone="warning">
            <span className="font-semibold">{t("admissions.reasonLabel")}: </span>
            {row.reason}
          </Alert>
        ) : null}
        {row.status === "draft" ? <Alert tone="info">{t("admissions.draftHelp")}</Alert> : null}
        {row.status === "incomplete" ? <Alert tone="info">{t("admissions.incompleteHelp")}</Alert> : null}
      </div>
    </Dialog>
  );
}

/** Ask for more information, or refuse — both need a reason the parent can act on (STU-02). */
function ReasonDialog({
  row,
  mode,
  onClose,
  onDone,
}: {
  row: AdmissionRow;
  mode: "incomplete" | "reject";
  onClose: () => void;
  onDone: () => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [reason, setReason] = useState("");
  const act = useMutation({
    mutationFn: () =>
      api.post(`/admissions/${row.id}/${mode === "reject" ? "reject" : "mark-incomplete"}`, { reason }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ["admissions"] });
      onDone();
    },
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={mode === "reject" ? t("action.reject") : t("admissions.askInfo")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            variant={mode === "reject" ? "danger" : "secondary"}
            disabled={reason.trim().length < 3}
            loading={act.isPending}
            onClick={() => act.mutate()}
          >
            {mode === "reject" ? t("action.reject") : t("admissions.askInfo")}
          </Button>
        </>
      }
    >
      <Field label={t("form.reason")} hint={t("admissions.reasonHint")} required>
        {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
      </Field>
      {act.error ? (
        <div className="mt-3">
          <Alert tone="danger">{isApiError(act.error) ? act.error.message : t("error.INTERNAL")}</Alert>
        </div>
      ) : null}
    </Dialog>
  );
}

/** Approve into a student: pick the section, confirm it is not a duplicate (STU-02/03). */
function ApproveDialog({ row, onClose }: { row: AdmissionRow; onClose: () => void }) {
  const navigate = useNavigate();
  const toast = useToast();
  const qc = useQueryClient();
  const levels = useLevels();
  const [sectionId, setSectionId] = useState("");
  const [notDup, setNotDup] = useState(false);
  const [dups, setDups] = useState<{ studentId: string; admissionNumber: string; name: string }[] | null>(
    null,
  );
  const cls = (levels.data?.data ?? [])
    .flatMap((l) => l.classes)
    .find((c) => c.id === row.applicant?.appliedClassId);
  const approve = useMutation({
    mutationFn: () =>
      api.post<{ studentId: string; admissionNumber: string }>(`/admissions/${row.id}/approve`, {
        sectionId,
        notDuplicateConfirmed: notDup,
      }),
    onSuccess: async (r) => {
      toast("success", t("students.admitted", { number: r.admissionNumber }));
      await qc.invalidateQueries({ queryKey: ["admissions"] });
      navigate(`/students/${r.studentId}`);
    },
    onError: (e) => {
      const found = isApiError(e) ? e.details?.possibleDuplicates : undefined;
      if (Array.isArray(found) && found.length) {
        setDups(found as { studentId: string; admissionNumber: string; name: string }[]);
      } else {
        toast("danger", isApiError(e) ? e.message : t("error.INTERNAL"));
      }
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("action.approve")}
      description={rowName(row)}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            variant="success"
            disabled={!sectionId || (!!dups && !notDup)}
            loading={approve.isPending}
            onClick={() => approve.mutate()}
          >
            {t("action.approve")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {dups ? (
          <Alert tone="warning" title={t("students.possibleDuplicate")}>
            <ul className="mt-1 list-inside list-disc text-sm">
              {dups.map((d) => (
                <li key={d.studentId}>
                  {d.name} · {d.admissionNumber}
                </li>
              ))}
            </ul>
            <label className="mt-2 flex items-center gap-2">
              <input type="checkbox" checked={notDup} onChange={(e) => setNotDup(e.target.checked)} />
              {t("students.notDuplicate")}
            </label>
          </Alert>
        ) : null}
        <Field label={t("students.chooseSection")} required>
          {(p) => (
            <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              <option value="">{t("form.choose")}</option>
              {(cls?.sections ?? []).map((s) => (
                <option key={s.id} value={s.id}>
                  {s.label}
                </option>
              ))}
            </Select>
          )}
        </Field>
      </div>
    </Dialog>
  );
}

/** Change an application that is not yet decided (STU-02). */
function EditDialog({ row, onClose }: { row: AdmissionRow; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const update = useMutation({
    mutationFn: (v: AdmissionCreateInput) => api.patch(`/admissions/${row.id}`, v),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["admissions"] });
      onClose();
    },
  });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("admissions.editTitle")} wide>
      <AdmissionForm
        initial={row.applicant}
        submitLabel={t("action.save")}
        pending={update.isPending}
        error={update.error}
        onSubmit={(v) => update.mutate(v)}
      />
    </Dialog>
  );
}

interface StudentDocument {
  id: string;
  type: string;
  createdAt: string;
  createdBy: string;
}

const DOCUMENT_TYPES = [
  "Birth certificate",
  "Immunization record",
  "Previous school report",
  "Photo",
  "Other",
];

/** Documents kept for one student: list, upload a PDF or photo, download (STU-05). */
export function StudentDocumentsCard({ studentId }: { studentId: string }) {
  const { can } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const fileRef = useRef<HTMLInputElement>(null);
  const [type, setType] = useState(DOCUMENT_TYPES[0]);
  const docs = useQuery({
    queryKey: ["student-documents", studentId],
    queryFn: () => api.get<{ data: StudentDocument[] }>(`/students/${studentId}/documents`),
  });
  const upload = useMutation({
    mutationFn: async (file: File) => {
      const data = await new Promise<string>((resolve, reject) => {
        const r = new FileReader();
        r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
        r.onerror = () => reject(r.error);
        r.readAsDataURL(file);
      });
      return api.post(`/students/${studentId}/documents`, { type, data });
    },
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["student-documents", studentId] });
    },
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  const download = useMutation({
    mutationFn: (docId: string) =>
      api.get<{ ready: boolean; url?: string; message?: string }>(
        `/students/${studentId}/documents/${docId}/download`,
      ),
    onSuccess: (a) => (a.ready && a.url ? window.location.assign(a.url) : toast("danger", a.message ?? "")),
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  return (
    <Card>
      <CardHeader
        title={t("documents.title")}
        description={t("documents.help")}
        action={
          can("student.write") ? (
            <>
              <Select
                aria-label={t("documents.type")}
                className="w-48"
                value={type}
                onChange={(e) => setType(e.target.value)}
              >
                {DOCUMENT_TYPES.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </Select>
              <input
                ref={fileRef}
                type="file"
                accept=".pdf,.jpg,.jpeg,image/jpeg"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0];
                  if (f) upload.mutate(f);
                  e.target.value = "";
                }}
              />
              <Button
                variant="secondary"
                size="sm"
                icon={<FileUp className="h-4 w-4" aria-hidden />}
                loading={upload.isPending}
                onClick={() => fileRef.current?.click()}
              >
                {t("documents.upload")}
              </Button>
            </>
          ) : null
        }
      />
      <CardBody>
        {docs.isLoading ? (
          <Skeleton className="h-20" />
        ) : docs.error ? (
          <ErrorState error={docs.error} onRetry={() => void docs.refetch()} />
        ) : !docs.data!.data.length ? (
          <EmptyState title={t("empty.documents")} />
        ) : (
          <ul className="divide-y divide-surface-line">
            {docs.data!.data.map((d) => (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <div className="font-semibold">{d.type}</div>
                  <div className="text-sm text-ink-soft">{d.createdAt.slice(0, 10)}</div>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  loading={download.isPending}
                  onClick={() => download.mutate(d.id)}
                >
                  {t("action.download")}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </CardBody>
    </Card>
  );
}
