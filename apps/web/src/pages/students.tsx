import { useEffect, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, FileSpreadsheet, Search, UserPlus } from "lucide-react";
import type { AdmissionCreateInput } from "@educore/shared";
import { AdmissionForm, StudentDocumentsCard } from "./admissions";
import { TransferGradesCard } from "./transferGrades";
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
import { SlipsDialog, type SlipsResult } from "./portalAccounts";
import { Tabs } from "@/components/ui/tabs";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { Money } from "@/components/ui/money";
import { useLevels } from "./setup";
import { useDebounced } from "@/hooks/useDebounced";
import type { Statement } from "./fees";
import {
  AddParentButton,
  ClassCard,
  EditStudentButton,
  ParentChangeActions,
  type StudentForChange,
} from "./studentChanges";

export interface StudentRow {
  id: string;
  admissionNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  classLabel: string | null;
  status?: string;
}

export function useStudentSearch(q: string, enabled = true, everyone = false) {
  const dq = useDebounced(q.trim());
  return useQuery({
    queryKey: ["students", dq, everyone],
    queryFn: () =>
      api.get<{ data: StudentRow[] }>(
        `/students?limit=50${dq ? `&q=${encodeURIComponent(dq)}` : ""}${everyone ? "&who=all" : ""}`,
      ),
    enabled,
  });
}

export const fullName = (s: { firstName: string; middleName?: string | null; lastName: string }) =>
  [s.firstName, s.middleName, s.lastName].filter(Boolean).join(" ");

export function StudentsPage() {
  const navigate = useNavigate();
  const { can } = useSession();
  // The top-bar search lands here with ?q=…; keep the box in step with the address.
  const [params] = useSearchParams();
  const urlQ = params.get("q") ?? "";
  const [q, setQ] = useState(urlQ);
  useEffect(() => setQ(urlQ), [urlQ]);
  const [everyone, setEveryone] = useState(false);
  const list = useStudentSearch(
    q,
    true,
    everyone && can(["student.write", "enrollment.manage", "finance.read"]),
  );
  return (
    <>
      <PageHeader
        title={t("nav.students")}
        help={t("help.students")}
        action={
          can("admission.manage") || can("import.run") ? (
            <div className="flex flex-wrap gap-2">
              {can("import.run") ? (
                <Button asChild variant="secondary">
                  <Link to="/students/import">
                    <FileSpreadsheet className="h-5 w-5" aria-hidden />
                    {t("import.open")}
                  </Link>
                </Button>
              ) : null}
              {can("admission.manage") ? (
                <Button asChild>
                  <Link to="/students/new">
                    <UserPlus className="h-5 w-5" aria-hidden />
                    {t("action.addStudent")}
                  </Link>
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />
      <Card>
        <div className="border-b border-surface-line p-4">
          <label className="relative block">
            <span className="sr-only">{t("students.search")}</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-faint"
              aria-hidden
            />
            <Input
              className="pl-10"
              placeholder={t("students.search")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              type="search"
            />
          </label>
          {can(["student.write", "enrollment.manage", "finance.read"]) ? (
            <label className="mt-3 flex items-center gap-2 text-sm">
              <input type="checkbox" checked={everyone} onChange={(e) => setEveryone(e.target.checked)} />
              {t("students.showLeft")}
            </label>
          ) : null}
        </div>
        {list.isLoading ? (
          <div className="space-y-2 p-4">
            {[1, 2, 3, 4].map((i) => (
              <Skeleton key={i} className="h-10" />
            ))}
          </div>
        ) : list.error ? (
          <ErrorState error={list.error} onRetry={() => void list.refetch()} />
        ) : list.data!.data.length === 0 ? (
          <EmptyState title={q ? t("empty.searchNoMatch") : t("empty.students")} />
        ) : (
          <DataTable
            rows={list.data!.data}
            rowKey={(r) => r.id}
            onRowClick={(r) => navigate(`/students/${r.id}`)}
            mobileTitle={(r) => fullName(r)}
            columns={[
              {
                key: "name",
                header: t("students.name"),
                cell: (r) => <span className="font-semibold">{fullName(r)}</span>,
                hideOnMobile: true,
              },
              {
                key: "no",
                header: t("students.number"),
                cell: (r) => <span className="font-mono text-xs">{r.admissionNumber}</span>,
              },
              {
                key: "class",
                header: t("form.class"),
                cell: (r) =>
                  r.status && r.status !== "active" ? (
                    <StatusBadge status={r.status} />
                  ) : (
                    (r.classLabel ?? "—")
                  ),
              },
            ]}
          />
        )}
      </Card>
    </>
  );
}

export interface ParentLink {
  linkId?: string;
  guardianId?: string;
  name: string;
  phone: string;
  relationship?: string;
  isPrimary?: boolean;
  verified?: boolean;
  portalAccess?: boolean;
  hasAccount?: boolean;
  altPhone?: string | null;
  smsOptOut?: boolean;
}

interface StudentDetail extends StudentRow, StudentForChange {
  parents: ParentLink[];
}

type ProfileTab = "details" | "parents" | "fees" | "documents" | "transfer";

export function StudentProfilePage() {
  const { id = "" } = useParams();
  const { can, feature } = useSession();
  const [tab, setTab] = useState<ProfileTab>("details");
  const q = useQuery({ queryKey: ["student", id], queryFn: () => api.get<StudentDetail>(`/students/${id}`) });
  const showFees = feature("fees") && can(["finance.read", "payment.record"]);
  const showTransfer = feature("grades") && can(["transfer_grades.enter", "correction.approve"]);
  const fees = useQuery({
    queryKey: ["statement", id],
    queryFn: () => api.get<Statement>(`/students/${id}/statement`),
    enabled: showFees && tab === "fees",
  });
  const back = (
    <Link
      to="/students"
      className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-action hover:underline"
    >
      <ArrowLeft className="h-4 w-4" aria-hidden />
      {t("nav.students")}
    </Link>
  );
  if (q.isLoading)
    return (
      <>
        <PageHeader title={<Skeleton className="h-8 w-64" />} back={back} />
        <Skeleton className="h-64" />
      </>
    );
  if (q.error)
    return (
      <>
        <PageHeader title={t("nav.students")} back={back} />
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      </>
    );
  const s = q.data!;
  const tabs: { key: ProfileTab; label: string }[] = [
    { key: "details", label: t("students.details") },
    { key: "parents", label: t("students.parents") },
  ];
  if (showFees) tabs.push({ key: "fees", label: t("nav.fees") });
  if (showTransfer) tabs.push({ key: "transfer", label: t("transfer.title") });
  tabs.push({ key: "documents", label: t("documents.title") });
  return (
    <>
      <PageHeader
        back={back}
        title={fullName(s)}
        help={`${s.admissionNumber} · ${s.classLabel ?? t("students.noClass")}`}
        action={s.status ? <StatusBadge status={s.status} /> : null}
      />
      <Tabs tabs={tabs} value={tab} onChange={setTab}>
        {tab === "details" ? (
          <div className="space-y-5">
            <Card>
              <CardHeader title={t("students.details")} action={<EditStudentButton student={s} />} />
              <CardBody>
                <dl className="grid gap-4 sm:grid-cols-2">
                  <Detail label={t("students.number")} value={s.admissionNumber} />
                  <Detail label={t("form.class")} value={s.classLabel ?? "—"} />
                  {s.dateOfBirth ? <Detail label={t("form.dateOfBirth")} value={s.dateOfBirth} /> : null}
                  {s.sex ? (
                    <Detail
                      label={t("form.sex")}
                      value={s.sex === "female" ? t("form.sexFemale") : t("form.sexMale")}
                    />
                  ) : null}
                  {s.nationality !== undefined ? (
                    <Detail label={t("form.nationality")} value={s.nationality ?? "—"} />
                  ) : null}
                </dl>
              </CardBody>
            </Card>
            {s.dateOfBirth ? <ClassCard student={s} /> : null}
          </div>
        ) : null}
        {tab === "parents" ? (
          <Card>
            <CardHeader
              title={t("students.parents")}
              action={<AddParentButton studentId={s.id} count={s.parents.length} />}
            />
            {s.parents.length === 0 ? (
              <EmptyState title={t("empty.parents")} />
            ) : (
              <ul className="divide-y divide-surface-line">
                {s.parents.map((p) => (
                  <ParentRow key={p.linkId ?? p.phone + p.name} parent={p} studentId={s.id} />
                ))}
              </ul>
            )}
          </Card>
        ) : null}
        {tab === "documents" ? <StudentDocumentsCard studentId={s.id} /> : null}
        {tab === "transfer" ? <TransferGradesCard studentId={s.id} /> : null}
        {tab === "fees" ? (
          fees.isLoading ? (
            <Skeleton className="h-40" />
          ) : fees.error ? (
            <ErrorState error={fees.error} />
          ) : (
            <Card>
              <CardBody className="space-y-2">
                <div className="text-sm text-ink-soft">{t("money.owed")}</div>
                <div className="flex gap-6 text-xl font-bold">
                  <Money amountMinor={fees.data!.owed.USD} currency="USD" />
                  <Money amountMinor={fees.data!.owed.LRD} currency="LRD" />
                </div>
                <Button asChild variant="secondary">
                  <Link to={`/fees?student=${s.id}`}>{t("action.viewAll")}</Link>
                </Button>
              </CardBody>
            </Card>
          )
        ) : null}
      </Tabs>
    </>
  );
}

const Detail = ({ label, value }: { label: string; value: string }) => (
  <div>
    <dt className="text-sm text-ink-soft">{label}</dt>
    <dd className="font-semibold">{value}</dd>
  </div>
);

export function AdmissionPage() {
  const toast = useToast();
  const navigate = useNavigate();
  const { can } = useSession();
  const levels = useLevels();
  const [created, setCreated] = useState<{ id: string; classId: string; duplicates: unknown[] } | null>(null);
  const [sectionId, setSectionId] = useState("");
  const [notDuplicate, setNotDuplicate] = useState(false);
  const create = useMutation({
    mutationFn: (v: AdmissionCreateInput) =>
      api.post<{ id: string; possibleDuplicates: unknown[] }>("/admissions", {
        ...v,
        middleName: v.middleName || undefined,
        nationality: v.nationality || undefined,
        previousSchool: v.previousSchool || undefined,
      }),
    onSuccess: (r, v) =>
      setCreated({ id: r.id, classId: v.appliedClassId, duplicates: r.possibleDuplicates ?? [] }),
  });
  const approve = useMutation({
    mutationFn: () =>
      api.post<{ studentId: string; admissionNumber: string }>(`/admissions/${created!.id}/approve`, {
        sectionId,
        notDuplicateConfirmed: notDuplicate,
      }),
    onSuccess: (r) => {
      toast("success", t("students.admitted", { number: r.admissionNumber }));
      navigate(`/students/${r.studentId}`);
    },
  });
  const classes = (levels.data?.data ?? []).flatMap((l) => l.classes.map((c) => ({ ...c, level: l.name })));
  const sections = classes.find((c) => c.id === created?.classId)?.sections ?? [];

  return (
    <>
      <PageHeader
        title={t("action.addStudent")}
        help={t("help.admission")}
        back={
          <Link
            to="/students"
            className="mb-3 inline-flex items-center gap-1 text-sm font-semibold text-action hover:underline"
          >
            <ArrowLeft className="h-4 w-4" aria-hidden />
            {t("nav.students")}
          </Link>
        }
      />
      {!created ? (
        <AdmissionForm
          submitLabel={t("students.sendForApproval")}
          pending={create.isPending}
          error={create.error}
          onSubmit={(v) => create.mutate(v)}
        />
      ) : (
        <Card>
          <CardHeader title={t("students.waitingApproval")} description={t("students.waitingApprovalHelp")} />
          <CardBody className="space-y-4">
            {created.duplicates.length ? (
              <Alert tone="warning" title={t("students.possibleDuplicate")}>
                <label className="mt-2 flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={notDuplicate}
                    onChange={(e) => setNotDuplicate(e.target.checked)}
                  />
                  {t("students.notDuplicate")}
                </label>
              </Alert>
            ) : null}
            {approve.error ? (
              <Alert tone="danger">
                {isApiError(approve.error) ? approve.error.message : t("error.INTERNAL")}
              </Alert>
            ) : null}
            {can("admission.manage") ? (
              <>
                <Field label={t("students.chooseSection")} required>
                  {(p) => (
                    <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                      <option value="">{t("form.choose")}</option>
                      {sections.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.label}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                <Button
                  onClick={() => approve.mutate()}
                  disabled={!sectionId}
                  loading={approve.isPending}
                  variant="success"
                >
                  {t("action.approve")}
                </Button>
              </>
            ) : (
              <Alert tone="info">{t("students.someoneElseApproves")}</Alert>
            )}
          </CardBody>
        </Card>
      )}
    </>
  );
}

/** One parent of a student: confirm the link, invite to the parent page, hide or show this child (STU-07, PRT-01, PRT-06). */
function ParentRow({ parent: p, studentId }: { parent: ParentLink; studentId: string }) {
  const { can, feature } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const [slips, setSlips] = useState<SlipsResult | null>(null);
  const [hideOpen, setHideOpen] = useState(false);
  const [reason, setReason] = useState("");
  const refresh = () => qc.invalidateQueries({ queryKey: ["student", studentId] });
  const fail = (e: unknown) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL"));
  const verify = useMutation({
    mutationFn: () => api.post(`/guardian-links/${p.linkId}/verify`),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await refresh();
    },
    onError: fail,
  });
  const invite = useMutation({
    mutationFn: () => api.post<SlipsResult>(`/guardians/${p.guardianId}/portal-invite`),
    onSuccess: async (r) => {
      setSlips(r);
      await refresh();
    },
    onError: fail,
  });
  const visibility = useMutation({
    mutationFn: (visible: boolean) =>
      api.post(`/guardian-links/${p.linkId}/portal-access`, visible ? { visible } : { visible, reason }),
    onSuccess: async () => {
      setHideOpen(false);
      setReason("");
      toast("success", t("toast.saved"));
      await refresh();
    },
    onError: fail,
  });
  const portal = feature("parent_portal") && can("portal.manage") && !!p.linkId;
  return (
    <li className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
      <div>
        <div className="font-semibold">{p.name}</div>
        <div className="text-sm text-ink-soft">{[p.relationship, p.phone].filter(Boolean).join(" · ")}</div>
        <div className="mt-1 flex flex-wrap gap-2">
          {p.isPrimary ? <Badge variant="info">{t("students.mainContact")}</Badge> : null}
          {p.verified === false ? <Badge variant="warning">{t("students.notConfirmed")}</Badge> : null}
          {p.portalAccess === false ? <Badge variant="danger">{t("students.hiddenFromParent")}</Badge> : null}
        </div>
      </div>
      <div className="flex flex-wrap gap-2">
        {p.verified === false && p.linkId && can("guardian.verify") ? (
          <Button size="sm" variant="secondary" loading={verify.isPending} onClick={() => verify.mutate()}>
            {t("students.confirmParent")}
          </Button>
        ) : null}
        {portal && p.verified && p.portalAccess !== false ? (
          <Button size="sm" variant="secondary" loading={invite.isPending} onClick={() => invite.mutate()}>
            {t("students.inviteParent")}
          </Button>
        ) : null}
        {portal && p.portalAccess !== false ? (
          <Button size="sm" variant="ghost" onClick={() => setHideOpen(true)}>
            {t("students.hideChild")}
          </Button>
        ) : null}
        {portal && p.portalAccess === false ? (
          <Button
            size="sm"
            variant="secondary"
            loading={visibility.isPending}
            onClick={() => visibility.mutate(true)}
          >
            {t("students.showChild")}
          </Button>
        ) : null}
        <ParentChangeActions parent={p} studentId={studentId} />
      </div>
      {slips ? <SlipsDialog result={slips} onClose={() => setSlips(null)} /> : null}
      <Dialog
        open={hideOpen}
        onOpenChange={setHideOpen}
        title={t("students.hideChild")}
        description={t("students.hideHelp")}
        footer={
          <>
            <Button variant="secondary" onClick={() => setHideOpen(false)}>
              {t("action.cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 10}
              loading={visibility.isPending}
              onClick={() => visibility.mutate(false)}
            >
              {t("students.hideChild")}
            </Button>
          </>
        }
      >
        <Field label={t("students.hideReason")} hint={t("form.reasonHint")} required>
          {(fp) => <Textarea {...fp} value={reason} onChange={(e) => setReason(e.target.value)} />}
        </Field>
      </Dialog>
    </li>
  );
}
