import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Plus, ShieldCheck } from "lucide-react";
import type { Permission } from "@educore/shared";
import { t, isWordKey } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { NotReady, PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { roleWord } from "@/layouts/UserMenu";

const word = (k: string) => (isWordKey(k) ? t(k) : k);

export function ResultsPage() {
  return (
    <>
      <PageHeader title={t("nav.results")} help={t("help.results")} />
      <NotReady requirementIds="RES-05 · RES-06 · RES-07" />
    </>
  );
}
export function ReportsPage() {
  return (
    <>
      <PageHeader title={t("nav.reports")} help={t("help.reports")} />
      <NotReady requirementIds="REP-01 – REP-06" />
    </>
  );
}

export function MessagesPage() {
  const q = useQuery({
    queryKey: ["sms"],
    queryFn: () =>
      api.get<{
        data: {
          id: string;
          kind: string;
          status: string;
          toPhone: string;
          createdAt: string;
          sentAt: string | null;
        }[];
      }>("/sms-messages"),
  });
  return (
    <>
      <PageHeader title={t("nav.messages")} help={t("help.messages")} />
      <Card>
        {q.isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : q.data!.data.length === 0 ? (
          <EmptyState title={t("empty.messages")} />
        ) : (
          <DataTable
            rows={q.data!.data}
            rowKey={(r) => r.id}
            mobileTitle={(r) => r.toPhone}
            columns={[
              {
                key: "to",
                header: t("messages.to"),
                cell: (r) => <span className="font-mono text-xs">{r.toPhone}</span>,
                hideOnMobile: true,
              },
              { key: "kind", header: t("messages.kind"), cell: (r) => word(`sms.kind_${r.kind}`) },
              {
                key: "when",
                header: t("messages.when"),
                cell: (r) => new Date(r.createdAt).toLocaleString(),
              },
              { key: "st", header: t("status.label"), cell: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
        )}
      </Card>
    </>
  );
}

interface Role {
  id: string;
  code: string | null;
  kind: string;
  name: string;
  description: string | null;
  permissions: { code: string; scope: string }[];
}
interface Staff {
  membershipId: string;
  name: string;
  status: string;
  roles: { id: string; code: string | null; name: string }[];
  portalOnly: boolean;
}

export function StaffPage() {
  const { feature } = useSession();
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => api.get<{ data: Staff[] }>("/staff") });
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api.get<{ data: Role[] }>("/roles") });
  const [roleOpen, setRoleOpen] = useState(false);
  const [editing, setEditing] = useState<Staff | null>(null);
  const roleName = (r: { code: string | null; name: string }) => (r.code ? roleWord(r.code) : r.name);
  return (
    <>
      <PageHeader
        title={t("nav.staffRoles")}
        help={t("help.staff")}
        action={
          feature("custom_roles") ? (
            <Button icon={<Plus className="h-5 w-5" aria-hidden />} onClick={() => setRoleOpen(true)}>
              {t("action.makeRole")}
            </Button>
          ) : null
        }
      />
      <div className="space-y-5">
        <Card>
          <CardHeader title={t("roles.people")} />
          {staff.isLoading ? (
            <Skeleton className="m-4 h-40" />
          ) : staff.error ? (
            <ErrorState error={staff.error} onRetry={() => void staff.refetch()} />
          ) : (
            <DataTable
              rows={staff.data!.data.filter((s) => !s.portalOnly)}
              rowKey={(r) => r.membershipId}
              onRowClick={setEditing}
              mobileTitle={(r) => r.name}
              columns={[
                {
                  key: "name",
                  header: t("students.name"),
                  cell: (r) => <span className="font-semibold">{r.name}</span>,
                  hideOnMobile: true,
                },
                {
                  key: "roles",
                  header: t("roles.roles"),
                  cell: (r) => (
                    <div className="flex flex-wrap justify-end gap-1 md:justify-start">
                      {r.roles.map((x) => (
                        <Badge key={x.id}>{roleName(x)}</Badge>
                      ))}
                    </div>
                  ),
                },
                { key: "st", header: t("status.label"), cell: (r) => <StatusBadge status={r.status} /> },
              ]}
            />
          )}
        </Card>
        <Card>
          <CardHeader title={t("roles.roles")} description={t("roles.rolesHelp")} />
          {roles.isLoading ? (
            <Skeleton className="m-4 h-40" />
          ) : roles.error ? (
            <ErrorState error={roles.error} />
          ) : (
            <ul className="divide-y divide-surface-line">
              {roles.data!.data.map((r) => (
                <li key={r.id} className="flex flex-wrap items-center justify-between gap-2 px-5 py-3">
                  <div>
                    <div className="font-semibold">{roleName(r)}</div>
                    <div className="text-sm text-ink-soft">
                      {t("roles.canDo", { count: r.permissions.length })}
                    </div>
                  </div>
                  <Badge variant={r.kind === "school" ? "info" : "neutral"}>
                    {r.kind === "system"
                      ? t("roles.fixed")
                      : r.kind === "builtin"
                        ? t("roles.builtIn")
                        : t("roles.schoolMade")}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </Card>
      </div>
      <NewRoleDialog open={roleOpen} onOpenChange={setRoleOpen} />
      {editing && roles.data ? (
        <AssignRolesDialog
          staff={editing}
          roles={roles.data.data.filter((r) => r.code !== "parent" && r.code !== "student")}
          onClose={() => setEditing(null)}
          roleName={roleName}
        />
      ) : null}
    </>
  );
}

function AssignRolesDialog({
  staff,
  roles,
  onClose,
  roleName,
}: {
  staff: Staff;
  roles: Role[];
  onClose: () => void;
  roleName: (r: Role) => string;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [ids, setIds] = useState<string[]>(staff.roles.map((r) => r.id));
  const m = useMutation({
    mutationFn: () => api.post(`/staff/${staff.membershipId}/roles`, { roleIds: ids }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      await qc.invalidateQueries({ queryKey: ["staff"] });
      onClose();
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={staff.name}
      description={t("roles.assignHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button loading={m.isPending} disabled={!ids.length} onClick={() => m.mutate()}>
            {t("action.save")}
          </Button>
        </>
      }
    >
      {m.error ? (
        <div className="mb-3">
          <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
        </div>
      ) : null}
      <ul className="space-y-2">
        {roles.map((r) => (
          <li key={r.id}>
            <label className="flex items-center gap-3 rounded-lg border border-surface-line px-3 py-2.5">
              <input
                type="checkbox"
                className="h-5 w-5"
                checked={ids.includes(r.id)}
                onChange={(e) =>
                  setIds((x) => (e.target.checked ? [...x, r.id] : x.filter((y) => y !== r.id)))
                }
              />
              {roleName(r)}
            </label>
          </li>
        ))}
      </ul>
    </Dialog>
  );
}

function NewRoleDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const perms = useQuery({
    queryKey: ["permissions"],
    queryFn: () => api.get<{ data: { code: Permission; word: string; feature: string }[] }>("/permissions"),
    enabled: open,
  });
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<Permission[]>([]);
  const m = useMutation({
    mutationFn: () => api.post("/roles", { name, permissions: chosen }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      setName("");
      setChosen([]);
      await qc.invalidateQueries({ queryKey: ["roles"] });
      onOpenChange(false);
    },
  });
  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title={t("action.makeRole")}
      description={t("roles.newHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={() => onOpenChange(false)}>
            {t("action.cancel")}
          </Button>
          <Button
            loading={m.isPending}
            disabled={name.trim().length < 2 || !chosen.length}
            onClick={() => m.mutate()}
          >
            {t("action.save")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {m.error ? (
          <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
        ) : null}
        <Field label={t("roles.name")} required hint={t("roles.nameHint")}>
          {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <fieldset>
          <legend className="label">{t("roles.whatCanTheyDo")}</legend>
          {perms.isLoading ? (
            <Skeleton className="h-40" />
          ) : (
            <ul className="max-h-72 space-y-1 overflow-y-auto rounded-lg border border-surface-line p-2">
              {perms.data?.data.map((p) => (
                <li key={p.code}>
                  <label className="flex items-start gap-3 rounded-md px-2 py-1.5 hover:bg-surface-muted">
                    <input
                      type="checkbox"
                      className="mt-0.5 h-5 w-5"
                      checked={chosen.includes(p.code)}
                      onChange={(e) =>
                        setChosen((x) => (e.target.checked ? [...x, p.code] : x.filter((y) => y !== p.code)))
                      }
                    />
                    <span>{word(p.word)}</span>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      </div>
    </Dialog>
  );
}

interface SchoolInfo {
  name: string;
  code: string;
  county: string | null;
  phone: string | null;
  email: string | null;
  settings: Record<string, unknown>;
}

export function SettingsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { can } = useSession();
  const q = useQuery({ queryKey: ["school"], queryFn: () => api.get<SchoolInfo>("/school") });
  const [cutoff, setCutoff] = useState("");
  const [single, setSingle] = useState(false);
  const [studentsSeeFees, setStudentsSeeFees] = useState(false);
  const [delay, setDelay] = useState(0);
  const [reason, setReason] = useState("");
  useEffect(() => {
    const s = q.data?.settings;
    if (!s) return;
    setCutoff(String(s.sms_cutoff ?? "16:00"));
    setSingle(s.single_approver_mode === true);
    setStudentsSeeFees(s.students_see_fees === true);
    setDelay(Number(s.portal_release_delay_hours ?? 0));
  }, [q.data]);
  const m = useMutation({
    mutationFn: () =>
      api.patch("/school/settings", {
        sms_cutoff: cutoff,
        single_approver_mode: single,
        students_see_fees: studentsSeeFees,
        portal_release_delay_hours: delay,
        reason,
      }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      setReason("");
      await qc.invalidateQueries({ queryKey: ["school"] });
    },
  });
  const edit = can("school.settings.manage");
  return (
    <>
      <PageHeader title={t("nav.settings")} help={t("help.settings")} />
      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : (
        <div className="space-y-5">
          <Card>
            <CardHeader
              title={q.data!.name}
              description={[q.data!.code, q.data!.county, q.data!.phone].filter(Boolean).join(" · ")}
            />
          </Card>
          <Card>
            <CardHeader title={t("settings.rules")} />
            <CardBody className="space-y-5">
              {m.error ? (
                <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
              ) : null}
              <Field label={t("settings.smsCutoff")} hint={t("settings.smsCutoffHint")}>
                {(p) => (
                  <Input
                    {...p}
                    type="time"
                    disabled={!edit}
                    value={cutoff}
                    onChange={(e) => setCutoff(e.target.value)}
                    className="max-w-[10rem]"
                  />
                )}
              </Field>
              <Field label={t("settings.releaseDelay")} hint={t("settings.releaseDelayHint")}>
                {(p) => (
                  <Input
                    {...p}
                    type="number"
                    min={0}
                    max={72}
                    disabled={!edit}
                    value={delay}
                    onChange={(e) => setDelay(Number(e.target.value))}
                    className="max-w-[10rem]"
                  />
                )}
              </Field>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5"
                  disabled={!edit}
                  checked={studentsSeeFees}
                  onChange={(e) => setStudentsSeeFees(e.target.checked)}
                />
                <span>
                  <span className="font-semibold">{t("settings.studentsSeeFees")}</span>
                  <span className="block text-sm text-ink-soft">{t("settings.studentsSeeFeesHint")}</span>
                </span>
              </label>
              <label className="flex items-start gap-3">
                <input
                  type="checkbox"
                  className="mt-1 h-5 w-5"
                  disabled={!edit}
                  checked={single}
                  onChange={(e) => setSingle(e.target.checked)}
                />
                <span>
                  <span className="font-semibold">{t("settings.singleApprover")}</span>
                  <span className="block text-sm text-ink-soft">{t("settings.singleApproverHint")}</span>
                </span>
              </label>
              {edit ? (
                <>
                  <Field label={t("form.reason")} hint={t("settings.reasonHint")} required>
                    {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
                  </Field>
                  <Button
                    loading={m.isPending}
                    disabled={reason.trim().length < 5}
                    onClick={() => m.mutate()}
                  >
                    {t("action.save")}
                  </Button>
                </>
              ) : null}
            </CardBody>
          </Card>
        </div>
      )}
    </>
  );
}

export function PlanPage() {
  const q = useQuery({
    queryKey: ["plan"],
    queryFn: () =>
      api.get<{
        plan: string;
        features: { code: string; word: string; state: string; until: string | null }[];
      }>("/school/plan"),
  });
  return (
    <>
      <PageHeader title={t("nav.plan")} help={t("help.plan")} />
      {q.isLoading ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : (
        <Card>
          <CardHeader
            title={word(`plan.${q.data!.plan}`)}
            icon={<ShieldCheck className="h-5 w-5" aria-hidden />}
            description={t("plan.contact")}
          />
          <ul className="divide-y divide-surface-line">
            {q.data!.features.map((f) => (
              <li key={f.code} className="flex items-center justify-between px-5 py-3">
                <span className="font-medium">{word(f.word)}</span>
                <span className="flex items-center gap-2">
                  {f.until ? (
                    <span className="text-sm text-ink-soft">
                      {t("plan.until", { date: f.until.slice(0, 10) })}
                    </span>
                  ) : null}
                  <StatusBadge status={f.state} />
                </span>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </>
  );
}

export function NotFoundPage() {
  return (
    <div className="flex min-h-[50vh] flex-col items-center justify-center gap-4 text-center">
      <h1 className="text-2xl font-bold">{t("app.notFound")}</h1>
      <p className="text-ink-soft">{t("app.notFoundHelp")}</p>
      <Button asChild>
        <Link to="/">{t("nav.overview")}</Link>
      </Button>
    </div>
  );
}
