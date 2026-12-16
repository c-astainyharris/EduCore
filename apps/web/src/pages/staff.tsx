// Staff and roles (STF-01..07, D54): add people by phone, give one-time set-up codes,
// change roles, turn access off and on, and make school roles.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Plus, Power, UserPlus } from "lucide-react";
import { displayPhone, type Permission } from "@educore/shared";
import { t, isWordKey } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Input } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { roleWord } from "@/layouts/UserMenu";

const word = (k: string) => (isWordKey(k) ? t(k) : k);
const errorText = (e: unknown) => (isApiError(e) ? e.message : t("error.INTERNAL"));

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
  isYou: boolean;
  roles: { id: string; code: string | null; name: string }[];
  portalOnly: boolean;
}
interface IssuedCode {
  name: string;
  phone: string | null;
  code: string | null;
  expiresAt: string | null;
  smsQueued: boolean;
  purpose: "setup" | "reset" | "none";
}

const roleName = (r: { code: string | null; name: string }) => (r.code ? roleWord(r.code) : r.name);
/** Roles that can be given from the staff list: never Parent or Student, and Owner only by an owner. */
const staffRoles = (roles: Role[], isOwner: boolean) =>
  roles.filter((r) => r.code !== "parent" && r.code !== "student" && (isOwner || r.code !== "owner"));

export function StaffPage() {
  const { feature, me } = useSession();
  const isOwner = !!me?.roles.includes("owner");
  const staff = useQuery({ queryKey: ["staff"], queryFn: () => api.get<{ data: Staff[] }>("/staff") });
  const roles = useQuery({ queryKey: ["roles"], queryFn: () => api.get<{ data: Role[] }>("/roles") });
  const [roleOpen, setRoleOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [editing, setEditing] = useState<Staff | null>(null);
  const [issued, setIssued] = useState<IssuedCode | null>(null);
  return (
    <>
      <PageHeader
        title={t("nav.staffRoles")}
        help={t("help.staff")}
        action={
          <>
            {feature("custom_roles") ? (
              <Button
                variant="secondary"
                icon={<Plus className="h-5 w-5" aria-hidden />}
                onClick={() => setRoleOpen(true)}
              >
                {t("action.makeRole")}
              </Button>
            ) : null}
            <Button icon={<UserPlus className="h-5 w-5" aria-hidden />} onClick={() => setAddOpen(true)}>
              {t("staff.add")}
            </Button>
          </>
        }
      />
      <div className="space-y-5">
        <Card>
          <CardHeader title={t("roles.people")} description={t("staff.listHelp")} />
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
      {addOpen && roles.data ? (
        <AddStaffDialog
          roles={staffRoles(roles.data.data, isOwner)}
          onClose={() => setAddOpen(false)}
          onIssued={(c) => {
            setAddOpen(false);
            setIssued(c);
          }}
        />
      ) : null}
      {editing && roles.data ? (
        <StaffDialog
          staff={editing}
          roles={staffRoles(roles.data.data, isOwner)}
          isSelf={editing.isYou}
          onClose={() => setEditing(null)}
          onIssued={(c) => {
            setEditing(null);
            setIssued(c);
          }}
        />
      ) : null}
      {issued ? <CodeDialog issued={issued} onClose={() => setIssued(null)} /> : null}
    </>
  );
}

function RoleChecklist({
  roles,
  ids,
  setIds,
}: {
  roles: Role[];
  ids: string[];
  setIds: (f: (x: string[]) => string[]) => void;
}) {
  return (
    <fieldset>
      <legend className="label">{t("roles.roles")}</legend>
      <p className="hint mb-2">{t("roles.assignHelp")}</p>
      <ul className="grid gap-2 sm:grid-cols-2">
        {roles.map((r) => (
          <li key={r.id}>
            <label className="flex min-h-11 items-center gap-3 rounded-lg border border-surface-line px-3 py-2">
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
    </fieldset>
  );
}

function AddStaffDialog({
  roles,
  onClose,
  onIssued,
}: {
  roles: Role[];
  onClose: () => void;
  onIssued: (c: IssuedCode) => void;
}) {
  const qc = useQueryClient();
  const teacher = roles.find((r) => r.code === "teacher");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [ids, setIds] = useState<string[]>(teacher ? [teacher.id] : []);
  const m = useMutation({
    mutationFn: () =>
      api.post<{
        name: string;
        phone: string;
        setupCode: string | null;
        expiresAt: string | null;
        smsQueued: boolean;
      }>("/staff", {
        fullName,
        phone,
        ...(email.trim() ? { email: email.trim() } : {}),
        roleIds: ids,
      }),
    onSuccess: async (r) => {
      await qc.invalidateQueries({ queryKey: ["staff"] });
      onIssued({
        name: r.name,
        phone: r.phone,
        code: r.setupCode,
        expiresAt: r.expiresAt,
        smsQueued: r.smsQueued,
        purpose: r.setupCode ? "setup" : "none",
      });
    },
  });
  const fields = isApiError(m.error) ? (m.error.fields ?? {}) : {};
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={t("staff.add")}
      description={t("staff.addHelp")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            loading={m.isPending}
            disabled={fullName.trim().length < 3 || phone.trim().length < 7 || !ids.length}
            onClick={() => m.mutate()}
          >
            {t("staff.addButton")}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {m.error && !Object.keys(fields).length ? <Alert tone="danger">{errorText(m.error)}</Alert> : null}
        <Field label={t("staff.fullName")} required error={fields.fullName}>
          {(p) => (
            <Input {...p} autoComplete="off" value={fullName} onChange={(e) => setFullName(e.target.value)} />
          )}
        </Field>
        <Field label={t("staff.phone")} hint={t("staff.phoneHint")} required error={fields.phone}>
          {(p) => (
            <Input
              {...p}
              inputMode="tel"
              autoComplete="off"
              placeholder="0770 123 456"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
            />
          )}
        </Field>
        <Field label={t("staff.email")} hint={t("staff.emailHint")} error={fields.email}>
          {(p) => (
            <Input
              {...p}
              type="email"
              autoComplete="off"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          )}
        </Field>
        <RoleChecklist roles={roles} ids={ids} setIds={setIds} />
      </div>
    </Dialog>
  );
}

function StaffDialog({
  staff,
  roles,
  isSelf,
  onClose,
  onIssued,
}: {
  staff: Staff;
  roles: Role[];
  isSelf: boolean;
  onClose: () => void;
  onIssued: (c: IssuedCode) => void;
}) {
  const qc = useQueryClient();
  const toast = useToast();
  const [ids, setIds] = useState<string[]>(staff.roles.map((r) => r.id));
  const [confirm, setConfirm] = useState<"disable" | "enable" | "code" | null>(null);
  const done = async (msg: Parameters<typeof t>[0]) => {
    toast("success", t(msg));
    await qc.invalidateQueries({ queryKey: ["staff"] });
  };
  const saveRoles = useMutation({
    mutationFn: () => api.post(`/staff/${staff.membershipId}/roles`, { roleIds: ids }),
    onSuccess: async () => {
      await done("toast.saved");
      onClose();
    },
  });
  const access = useMutation({
    mutationFn: (to: "disable" | "enable") => api.post(`/staff/${staff.membershipId}/${to}`),
    onSuccess: async (_r, to) => {
      setConfirm(null);
      await done(to === "disable" ? "staff.turnedOff" : "staff.turnedOn");
      onClose();
    },
    onError: () => setConfirm(null),
  });
  const code = useMutation({
    mutationFn: () =>
      api.post<{
        purpose: "setup" | "reset";
        phone: string | null;
        code: string;
        expiresAt: string;
        smsQueued: boolean;
      }>(`/staff/${staff.membershipId}/reset-code`),
    onSuccess: (r) => {
      setConfirm(null);
      onIssued({
        name: staff.name,
        phone: r.phone,
        code: r.code,
        expiresAt: r.expiresAt,
        smsQueued: r.smsQueued,
        purpose: r.purpose,
      });
    },
    onError: () => setConfirm(null),
  });
  const error = saveRoles.error ?? access.error ?? code.error;
  const active = staff.status === "active";
  return (
    <>
      <Dialog
        open
        onOpenChange={(o) => !o && onClose()}
        title={staff.name}
        description={active ? undefined : t("staff.isOff")}
        footer={
          <>
            <Button variant="secondary" onClick={onClose}>
              {t("action.cancel")}
            </Button>
            <Button
              loading={saveRoles.isPending}
              disabled={!ids.length || isSelf || !active}
              onClick={() => saveRoles.mutate()}
            >
              {t("action.save")}
            </Button>
          </>
        }
      >
        <div className="space-y-5">
          {error ? <Alert tone="danger">{errorText(error)}</Alert> : null}
          {isSelf ? <Alert tone="info">{t("staff.notYourself")}</Alert> : null}
          {active ? <RoleChecklist roles={roles} ids={ids} setIds={setIds} /> : null}
          {!isSelf ? (
            <div className="flex flex-wrap gap-2 border-t border-surface-line pt-4">
              {active ? (
                <>
                  <Button
                    variant="secondary"
                    icon={<KeyRound className="h-4 w-4" aria-hidden />}
                    onClick={() => setConfirm("code")}
                  >
                    {t("staff.newCode")}
                  </Button>
                  <Button
                    variant="danger"
                    icon={<Power className="h-4 w-4" aria-hidden />}
                    onClick={() => setConfirm("disable")}
                  >
                    {t("staff.turnOff")}
                  </Button>
                </>
              ) : (
                <Button
                  variant="success"
                  icon={<Power className="h-4 w-4" aria-hidden />}
                  onClick={() => setConfirm("enable")}
                >
                  {t("staff.turnOn")}
                </Button>
              )}
            </div>
          ) : null}
        </div>
      </Dialog>
      <ConfirmDialog
        open={confirm !== null}
        onOpenChange={(o) => !o && setConfirm(null)}
        message={
          confirm === "disable"
            ? t("staff.turnOffConfirm", { name: staff.name })
            : confirm === "enable"
              ? t("staff.turnOnConfirm", { name: staff.name })
              : t("staff.newCodeConfirm", { name: staff.name })
        }
        confirmLabel={
          confirm === "disable"
            ? t("staff.turnOff")
            : confirm === "enable"
              ? t("staff.turnOn")
              : t("staff.newCode")
        }
        tone={confirm === "disable" ? "danger" : "primary"}
        loading={access.isPending || code.isPending}
        onConfirm={() => (confirm === "code" ? code.mutate() : confirm ? access.mutate(confirm) : undefined)}
      />
    </>
  );
}

/** Shows a one-time code once, big enough to read out over the phone or copy onto paper. */
function CodeDialog({ issued, onClose }: { issued: IssuedCode; onClose: () => void }) {
  const until = issued.expiresAt
    ? new Date(issued.expiresAt).toLocaleString([], { dateStyle: "medium", timeStyle: "short" })
    : "";
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={
        issued.purpose === "none"
          ? t("staff.addedTitle")
          : issued.purpose === "reset"
            ? t("staff.resetTitle")
            : t("staff.codeTitle")
      }
      description={issued.name}
      footer={<Button onClick={onClose}>{t("staff.codeDone")}</Button>}
    >
      {issued.code ? (
        <div className="space-y-4">
          <div className="rounded-lg bg-surface-muted py-5 text-center">
            <div className="text-sm text-ink-soft">{t("auth.setupCode")}</div>
            <div
              className="font-mono text-4xl font-bold tracking-[0.2em]"
              aria-label={issued.code.split("").join(" ")}
            >
              {issued.code.slice(0, 4)} {issued.code.slice(4)}
            </div>
            <div className="mt-1 text-sm text-ink-soft">{t("staff.codeUntil", { date: until })}</div>
          </div>
          <Alert tone="info" title={t("staff.howToUse")}>
            {t("staff.howToUseHelp")}
          </Alert>
          <p className="text-sm text-ink-soft">
            {issued.smsQueued
              ? t("staff.smsSent", { phone: issued.phone ? displayPhone(issued.phone) : "" })
              : t("staff.noSms")}
          </p>
          <p className="text-sm font-semibold text-warning-ink">{t("staff.codeOnce")}</p>
        </div>
      ) : (
        <Alert tone="success">{t("staff.alreadyHasPassword")}</Alert>
      )}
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
