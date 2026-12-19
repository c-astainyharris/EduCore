// EduCore team pages (PLAT-01, ENT-04/05): separate from school navigation.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Globe, KeyRound, LifeBuoy, Plus, Settings2, ShieldOff, ShieldCheck } from "lucide-react";
import { FEATURE_STATES, FEATURES, type FeatureCode } from "@educore/shared";
import { t, isWordKey } from "@/words";
import { api, isApiError } from "@/services/api";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { Alert, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { statusWord, when, type GrantView } from "./supportAccess";

const word = (k: string) => (isWordKey(k) ? t(k) : k);
interface SchoolRow {
  id: string;
  code: string;
  name: string;
  county: string | null;
  status: string;
  plan_code: string;
}

export function PlatformSchoolsPage() {
  const q = useQuery({
    queryKey: ["platform-schools"],
    queryFn: () => api.get<{ data: SchoolRow[] }>("/platform/schools"),
  });
  const [school, setSchool] = useState<SchoolRow | null>(null);
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader
        title={t("nav.platformSchools")}
        help={t("help.platform")}
        action={
          <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setAdding(true)}>
            {t("platform.createSchool")}
          </Button>
        }
      />
      <Card>
        {q.isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <DataTable
            rows={q.data!.data}
            rowKey={(r) => r.id}
            onRowClick={setSchool}
            mobileTitle={(r) => r.name}
            columns={[
              {
                key: "n",
                header: t("platform.school"),
                cell: (r) => <span className="font-semibold">{r.name}</span>,
                hideOnMobile: true,
              },
              {
                key: "c",
                header: t("platform.code"),
                cell: (r) => <span className="font-mono text-xs">{r.code}</span>,
              },
              { key: "p", header: t("nav.plan"), cell: (r) => <Badge>{word(`plan.${r.plan_code}`)}</Badge> },
              { key: "s", header: t("status.label"), cell: (r) => <StatusBadge status={r.status} /> },
            ]}
          />
        )}
      </Card>
      {school ? <FeaturesDialog school={school} onClose={() => setSchool(null)} /> : null}
      {adding ? <AddSchoolDialog onClose={() => setAdding(false)} /> : null}
    </>
  );
}

function FeaturesDialog({ school, onClose }: { school: SchoolRow; onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["platform-features", school.id],
    queryFn: () =>
      api.get<{ data: { feature: string; state: string; until: string | null; reason: string }[] }>(
        `/platform/schools/${school.id}/features`,
      ),
  });
  const [code, setCode] = useState<FeatureCode | null>(null);
  const [state, setState] = useState<string>("on");
  const [until, setUntil] = useState("");
  const [reason, setReason] = useState("");
  const m = useMutation({
    mutationFn: () =>
      api.patch(`/platform/schools/${school.id}/features/${code}`, { state, until: until || null, reason }),
    onSuccess: async () => {
      toast("success", t("toast.saved"));
      setCode(null);
      setReason("");
      setUntil("");
      await qc.invalidateQueries({ queryKey: ["platform-features", school.id] });
    },
  });
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={school.name}
      description={t("platform.featuresHelp")}
    >
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : (
        <div className="space-y-4">
          <SchoolActions school={school} onChanged={onClose} />
          <ul className="divide-y divide-surface-line rounded-lg border border-surface-line">
            {FEATURES.map((f) => {
              const row = q.data!.data.find((r) => r.feature === f.code);
              return (
                <li key={f.code} className="flex items-center justify-between gap-2 px-3 py-2">
                  <span className="text-sm font-medium">{word(f.word)}</span>
                  <span className="flex items-center gap-2">
                    <StatusBadge status={row?.state ?? "off"} />
                    <Button
                      size="sm"
                      variant="ghost"
                      aria-label={t("action.change")}
                      icon={<Settings2 className="h-4 w-4" aria-hidden />}
                      onClick={() => {
                        setCode(f.code);
                        setState(row?.state === "on" ? "off" : "on");
                      }}
                    />
                  </span>
                </li>
              );
            })}
          </ul>
          {code ? (
            <Card className="p-4">
              <CardHeader title={word(FEATURES.find((f) => f.code === code)!.word)} />
              <div className="space-y-3 p-4 pt-0">
                {m.error ? (
                  <Alert tone="danger">{isApiError(m.error) ? m.error.message : t("error.INTERNAL")}</Alert>
                ) : null}
                <Field label={t("platform.state")} required>
                  {(p) => (
                    <Select {...p} value={state} onChange={(e) => setState(e.target.value)}>
                      {FEATURE_STATES.map((s) => (
                        <option key={s} value={s}>
                          {word(`status.${s}`)}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
                {state === "grace" || state === "read_only" ? (
                  <Field label={t("platform.until")}>
                    {(p) => (
                      <Input {...p} type="date" value={until} onChange={(e) => setUntil(e.target.value)} />
                    )}
                  </Field>
                ) : null}
                <Field label={t("form.reason")} required hint={t("settings.reasonHint")}>
                  {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
                </Field>
                <Button loading={m.isPending} disabled={reason.trim().length < 5} onClick={() => m.mutate()}>
                  {t("action.save")}
                </Button>
              </div>
            </Card>
          ) : null}
        </div>
      )}
    </Dialog>
  );
}

export function PlatformPlansPage() {
  const q = useQuery({
    queryKey: ["platform-plans"],
    queryFn: () =>
      api.get<{ data: { code: string; name: string; features: string[]; isDefault: boolean }[] }>(
        "/platform/plans",
      ),
  });
  const [adding, setAdding] = useState(false);
  return (
    <>
      <PageHeader
        title={t("nav.platformPlans")}
        help={t("help.platformPlans")}
        action={
          <Button icon={<Plus className="h-4 w-4" aria-hidden />} onClick={() => setAdding(true)}>
            {t("platform.createPlan")}
          </Button>
        }
      />
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          {q.data!.data.map((p) => (
            <Card key={p.code}>
              <CardHeader title={p.isDefault ? word(`plan.${p.code}`) : p.name} />
              <ul className="space-y-1 px-5 pb-5 text-sm">
                {p.features.map((f) => (
                  <li key={f}>• {word(FEATURES.find((x) => x.code === f)?.word ?? f)}</li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
      {adding ? <AddPlanDialog onClose={() => setAdding(false)} /> : null}
    </>
  );
}

const apiMessage = (e: unknown) => (isApiError(e) ? e.message : t("error.INTERNAL"));

/** Add a school on a plan (PLAT-01). The first owner is added from the school's dialog. */
function AddSchoolDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const plans = useQuery({
    queryKey: ["platform-plans"],
    queryFn: () => api.get<{ data: { code: string; name: string; isDefault: boolean }[] }>("/platform/plans"),
  });
  const [f, setF] = useState({
    code: "",
    name: "",
    county: "",
    district: "",
    moeRegistrationNo: "",
    plan: "basic",
    subdomain: "",
  });
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) =>
    setF({ ...f, [k]: e.target.value });
  const m = useMutation({
    mutationFn: () =>
      api.post("/platform/schools", {
        ...f,
        code: f.code.toUpperCase(),
        moeRegistrationNo: f.moeRegistrationNo || undefined,
        subdomain: f.subdomain.trim().toLowerCase() || undefined,
      }),
    onSuccess: async () => {
      toast("success", t("platform.created"));
      await qc.invalidateQueries({ queryKey: ["platform-schools"] });
      onClose();
    },
  });
  const fields = isApiError(m.error) ? (m.error.fields ?? {}) : {};
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("platform.createSchool")}>
      <div className="grid gap-3">
        <Field label={t("platform.name")} error={fields.name} required>
          {(p) => <Input {...p} value={f.name} onChange={set("name")} />}
        </Field>
        <Field label={t("platform.code")} hint={t("platform.codeHint")} error={fields.code} required>
          {(p) => <Input {...p} value={f.code} maxLength={8} onChange={set("code")} />}
        </Field>
        <Field label={t("platform.subdomain")} hint={t("platform.subdomainHint")} error={fields.subdomain}>
          {(p) => <Input {...p} value={f.subdomain} maxLength={63} onChange={set("subdomain")} />}
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("platform.county")} error={fields.county} required>
            {(p) => <Input {...p} value={f.county} onChange={set("county")} />}
          </Field>
          <Field label={t("platform.district")} error={fields.district} required>
            {(p) => <Input {...p} value={f.district} onChange={set("district")} />}
          </Field>
        </div>
        <Field label={t("platform.moe")}>
          {(p) => <Input {...p} value={f.moeRegistrationNo} onChange={set("moeRegistrationNo")} />}
        </Field>
        <Field label={t("nav.plan")} error={fields.plan} required>
          {(p) => (
            <Select {...p} value={f.plan} onChange={set("plan")}>
              {(plans.data?.data ?? []).map((pl) => (
                <option key={pl.code} value={pl.code}>
                  {pl.isDefault ? word(`plan.${pl.code}`) : pl.name}
                </option>
              ))}
            </Select>
          )}
        </Field>
        {m.error && !isApiError(m.error) ? <Alert tone="danger">{apiMessage(m.error)}</Alert> : null}
        {isApiError(m.error) && !m.error.fields ? <Alert tone="danger">{m.error.message}</Alert> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button
            loading={m.isPending}
            disabled={!f.name || !f.code || !f.county || !f.district}
            onClick={() => m.mutate()}
          >
            {t("platform.createSchool")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** First owner, support access request, suspend or reactivate (PLAT-02..04). */
function SchoolActions({ school, onChanged }: { school: SchoolRow; onChanged: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [open, setOpen] = useState<"owner" | "support" | "status" | null>(null);
  const [owner, setOwner] = useState({ fullName: "", phone: "" });
  const [code, setCode] = useState<{ setupCode: string | null; hasPassword: boolean } | null>(null);
  const [support, setSupport] = useState({ reason: "", hours: "2" });
  const [reason, setReason] = useState("");
  const suspended = school.status === "suspended";

  const addOwner = useMutation({
    mutationFn: () =>
      api.post<{ setupCode: string | null; hasPassword: boolean }>(
        `/platform/schools/${school.id}/owner`,
        owner,
      ),
    onSuccess: (r) => setCode(r),
  });
  const ask = useMutation({
    mutationFn: () =>
      api.post("/platform/support-grants", {
        schoolId: school.id,
        reason: support.reason,
        hours: Number(support.hours),
      }),
    onSuccess: async () => {
      toast("success", t("support.asked"));
      setOpen(null);
      await qc.invalidateQueries({ queryKey: ["platform-support"] });
    },
  });
  const status = useMutation({
    mutationFn: () =>
      api.post(`/platform/schools/${school.id}/${suspended ? "reactivate" : "suspend"}`, { reason }),
    onSuccess: async () => {
      toast("success", t(suspended ? "platform.reactivated" : "platform.suspended"));
      await qc.invalidateQueries({ queryKey: ["platform-schools"] });
      onChanged();
    },
  });
  const ownerFields = isApiError(addOwner.error) ? (addOwner.error.fields ?? {}) : {};

  return (
    <div className="space-y-3">
      <SchoolAddress school={school} />
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          icon={<KeyRound className="h-4 w-4" aria-hidden />}
          onClick={() => setOpen("owner")}
        >
          {t("platform.owner")}
        </Button>
        <Button
          size="sm"
          variant="secondary"
          icon={<LifeBuoy className="h-4 w-4" aria-hidden />}
          onClick={() => setOpen("support")}
        >
          {t("support.ask")}
        </Button>
        <Button
          size="sm"
          variant={suspended ? "secondary" : "danger"}
          icon={
            suspended ? (
              <ShieldCheck className="h-4 w-4" aria-hidden />
            ) : (
              <ShieldOff className="h-4 w-4" aria-hidden />
            )
          }
          onClick={() => setOpen("status")}
        >
          {suspended ? t("platform.reactivate") : t("platform.suspend")}
        </Button>
      </div>

      {open === "owner" ? (
        <Card className="space-y-3 p-4">
          <p className="text-sm text-ink-soft">{t("platform.ownerHelp")}</p>
          {code ? (
            <Alert
              tone="success"
              title={code.setupCode ? t("platform.ownerAdded") : t("platform.ownerHasPassword")}
            >
              {code.setupCode ? (
                <span className="font-mono text-lg tracking-widest">{code.setupCode}</span>
              ) : null}
            </Alert>
          ) : (
            <>
              <Field label={t("staff.fullName")} error={ownerFields.fullName} required>
                {(p) => (
                  <Input
                    {...p}
                    value={owner.fullName}
                    onChange={(e) => setOwner({ ...owner, fullName: e.target.value })}
                  />
                )}
              </Field>
              <Field label={t("staff.phone")} error={ownerFields.phone} required>
                {(p) => (
                  <Input
                    {...p}
                    inputMode="tel"
                    value={owner.phone}
                    onChange={(e) => setOwner({ ...owner, phone: e.target.value })}
                  />
                )}
              </Field>
              {isApiError(addOwner.error) && !addOwner.error.fields ? (
                <Alert tone="danger">{addOwner.error.message}</Alert>
              ) : null}
              <Button
                loading={addOwner.isPending}
                disabled={!owner.fullName || !owner.phone}
                onClick={() => addOwner.mutate()}
              >
                {t("platform.owner")}
              </Button>
            </>
          )}
        </Card>
      ) : null}

      {open === "support" ? (
        <Card className="space-y-3 p-4">
          <p className="text-sm text-ink-soft">{t("support.askHelp")}</p>
          <Field label={t("support.reason")} required>
            {(p) => (
              <Textarea
                {...p}
                value={support.reason}
                onChange={(e) => setSupport({ ...support, reason: e.target.value })}
              />
            )}
          </Field>
          <Field label={t("support.hours")} required>
            {(p) => (
              <Input
                {...p}
                type="number"
                min={1}
                max={72}
                value={support.hours}
                onChange={(e) => setSupport({ ...support, hours: e.target.value })}
              />
            )}
          </Field>
          {ask.error ? <Alert tone="danger">{apiMessage(ask.error)}</Alert> : null}
          <Button
            loading={ask.isPending}
            disabled={support.reason.trim().length < 10}
            onClick={() => ask.mutate()}
          >
            {t("support.ask")}
          </Button>
        </Card>
      ) : null}

      {open === "status" ? (
        <Card className="space-y-3 p-4">
          {!suspended ? <p className="text-sm text-ink-soft">{t("platform.suspendHelp")}</p> : null}
          <Field label={t("form.reason")} hint={t("settings.reasonHint")} required>
            {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          {status.error ? <Alert tone="danger">{apiMessage(status.error)}</Alert> : null}
          <Button
            variant={suspended ? "primary" : "danger"}
            loading={status.isPending}
            disabled={reason.trim().length < 10}
            onClick={() => status.mutate()}
          >
            {suspended ? t("platform.reactivate") : t("platform.suspend")}
          </Button>
        </Card>
      ) : null}
    </div>
  );
}

interface DomainRow {
  id: string;
  kind: "subdomain" | "custom";
  address: string;
  status: "active" | "disabled" | "retired" | "pending";
  primary: boolean;
}

/** A school's web addresses (D72): see them, change the main one, turn one off or on. */
function SchoolAddress({ school }: { school: SchoolRow }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ["platform-domains", school.id];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<{ data: DomainRow[] }>(`/platform/domains?schoolId=${school.id}`),
  });
  const [open, setOpen] = useState<"change" | "toggle" | null>(null);
  const [label, setLabel] = useState("");
  const [reason, setReason] = useState("");
  const rows = (q.data?.data ?? []).filter((r) => r.status !== "retired");
  const main = rows.find((r) => r.primary) ?? rows[0];
  const done = async (w: Parameters<typeof t>[0]) => {
    toast("success", t(w));
    setOpen(null);
    setReason("");
    setLabel("");
    await qc.invalidateQueries({ queryKey: key });
  };
  const change = useMutation({
    mutationFn: () =>
      api.post(`/platform/schools/${school.id}/subdomain`, { label: label.trim().toLowerCase(), reason }),
    onSuccess: () => done("domains.changed"),
  });
  const toggle = useMutation({
    mutationFn: () =>
      api.post(`/platform/domains/${main!.id}/${main!.status === "active" ? "disable" : "enable"}`, {
        reason,
      }),
    onSuccess: () => done(main!.status === "active" ? "domains.disabled" : "domains.enabled"),
  });
  const labelError = isApiError(change.error) ? change.error.fields?.label : undefined;

  return (
    <Card className="space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-semibold">{t("domains.title")}</span>
        {q.isLoading ? (
          <Skeleton className="h-5 w-40" />
        ) : main ? (
          <>
            <span className="font-mono text-sm" data-testid="platform-address">
              {main.address}
            </span>
            <Badge variant={main.status === "active" ? "success" : "neutral"}>
              {word(`domains.status.${main.status}`)}
            </Badge>
          </>
        ) : (
          <span className="text-sm text-ink-soft">{t("domains.none")}</span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          variant="secondary"
          icon={<Globe className="h-4 w-4" aria-hidden />}
          onClick={() => setOpen("change")}
        >
          {t("domains.change")}
        </Button>
        {main && main.status !== "pending" ? (
          <Button size="sm" variant="secondary" onClick={() => setOpen("toggle")}>
            {main.status === "active" ? t("domains.disable") : t("domains.enable")}
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-ink-soft">{t("domains.customLater")}</p>
      {open === "change" ? (
        <div className="space-y-3">
          <p className="text-sm text-ink-soft">{t("domains.changeHelp")}</p>
          <Field label={t("domains.label")} hint={t("domains.labelHint")} error={labelError} required>
            {(p) => <Input {...p} value={label} maxLength={63} onChange={(e) => setLabel(e.target.value)} />}
          </Field>
          <Field label={t("form.reason")} hint={t("settings.reasonHint")} required>
            {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          {change.error && !labelError ? <Alert tone="danger">{apiMessage(change.error)}</Alert> : null}
          <Button
            loading={change.isPending}
            disabled={reason.trim().length < 10 || label.trim().length < 3}
            onClick={() => change.mutate()}
          >
            {t("domains.change")}
          </Button>
        </div>
      ) : null}
      {open === "toggle" && main ? (
        <div className="space-y-3">
          {main.status === "active" ? (
            <p className="text-sm text-ink-soft">{t("domains.disableHelp")}</p>
          ) : null}
          <Field label={t("form.reason")} hint={t("settings.reasonHint")} required>
            {(p) => <Textarea {...p} value={reason} onChange={(e) => setReason(e.target.value)} />}
          </Field>
          {toggle.error ? <Alert tone="danger">{apiMessage(toggle.error)}</Alert> : null}
          <Button
            variant={main.status === "active" ? "danger" : "primary"}
            loading={toggle.isPending}
            disabled={reason.trim().length < 10}
            onClick={() => toggle.mutate()}
          >
            {main.status === "active" ? t("domains.disable") : t("domains.enable")}
          </Button>
        </div>
      ) : null}
    </Card>
  );
}

/** Add a plan: a name and a set of features (7.3). */
function AddPlanDialog({ onClose }: { onClose: () => void }) {
  const qc = useQueryClient();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [chosen, setChosen] = useState<Set<FeatureCode>>(new Set());
  const m = useMutation({
    mutationFn: () => api.post("/platform/plans", { code, name, features: [...chosen] }),
    onSuccess: async () => {
      toast("success", t("platform.planCreated"));
      await qc.invalidateQueries({ queryKey: ["platform-plans"] });
      onClose();
    },
  });
  const fields = isApiError(m.error) ? (m.error.fields ?? {}) : {};
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()} title={t("platform.createPlan")}>
      <div className="grid gap-3">
        <Field label={t("platform.planName")} error={fields.name} required>
          {(p) => <Input {...p} value={name} onChange={(e) => setName(e.target.value)} />}
        </Field>
        <Field label={t("platform.planCode")} hint={t("platform.planCodeHint")} error={fields.code} required>
          {(p) => <Input {...p} value={code} onChange={(e) => setCode(e.target.value.toLowerCase())} />}
        </Field>
        <fieldset>
          <legend className="label">{t("platform.planFeatures")}</legend>
          <div className="mt-1 grid gap-1 sm:grid-cols-2">
            {FEATURES.map((f) => (
              <label key={f.code} className="flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={chosen.has(f.code)}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.target.checked) next.add(f.code);
                    else next.delete(f.code);
                    setChosen(next);
                  }}
                />
                {word(f.word)}
              </label>
            ))}
          </div>
        </fieldset>
        {isApiError(m.error) && !m.error.fields ? <Alert tone="danger">{m.error.message}</Alert> : null}
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={onClose}>
            {t("action.cancel")}
          </Button>
          <Button loading={m.isPending} disabled={!code || !name || !chosen.size} onClick={() => m.mutate()}>
            {t("platform.createPlan")}
          </Button>
        </div>
      </div>
    </Dialog>
  );
}

/** Support access across schools: requests, and opening a school while access is allowed (PLAT-04). */
export function PlatformSupportPage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["platform-support"],
    queryFn: () => api.get<{ data: GrantView[] }>("/platform/support-grants"),
  });
  const enter = useMutation({
    mutationFn: (id: string) => api.post(`/platform/support-grants/${id}/enter`),
    onSuccess: async () => {
      await qc.invalidateQueries();
      navigate("/", { replace: true });
    },
    onError: (e) => toast("danger", apiMessage(e)),
  });
  return (
    <>
      <PageHeader title={t("nav.platformSupport")} help={t("support.askHelp")} />
      <Card>
        {q.isLoading ? (
          <Skeleton className="m-4 h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <DataTable
            rows={q.data!.data}
            rowKey={(r) => r.id}
            mobileTitle={(r) => r.schoolName ?? ""}
            columns={[
              {
                key: "s",
                header: t("platform.school"),
                cell: (r) => <span className="font-semibold">{r.schoolName}</span>,
              },
              { key: "r", header: t("support.reason"), cell: (r) => r.reason },
              { key: "st", header: t("status.label"), cell: (r) => <Badge>{statusWord(r.status)}</Badge> },
              {
                key: "u",
                header: t("support.until"),
                cell: (r) => (r.status === "active" ? when(r.expiresAt) : ""),
              },
              {
                key: "a",
                header: "",
                cell: (r) =>
                  r.status === "active" ? (
                    <Button
                      size="sm"
                      loading={enter.isPending && enter.variables === r.id}
                      onClick={() => enter.mutate(r.id)}
                    >
                      {t("support.enter")}
                    </Button>
                  ) : null,
              },
            ]}
          />
        )}
      </Card>
    </>
  );
}
