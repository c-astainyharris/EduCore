// EduCore team pages (PLAT-01, ENT-04/05): separate from school navigation.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Settings2 } from "lucide-react";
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
  return (
    <>
      <PageHeader title={t("nav.platformSchools")} help={t("help.platform")} />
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
    queryFn: () => api.get<{ data: { code: string; name: string; features: string[] }[] }>("/platform/plans"),
  });
  return (
    <>
      <PageHeader title={t("nav.platformPlans")} help={t("help.platformPlans")} />
      {q.isLoading ? (
        <Skeleton className="h-40" />
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : (
        <div className="grid gap-5 md:grid-cols-3">
          {q.data!.data.map((p) => (
            <Card key={p.code}>
              <CardHeader title={word(`plan.${p.code}`)} />
              <ul className="space-y-1 px-5 pb-5 text-sm">
                {p.features.map((f) => (
                  <li key={f}>• {word(FEATURES.find((x) => x.code === f)?.word ?? f)}</li>
                ))}
              </ul>
            </Card>
          ))}
        </div>
      )}
    </>
  );
}
