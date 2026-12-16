// Parent and student sign-in (13.6.3, PRT-01..04): who can sign in, invite one person or a whole
// class, and print sign-in slips with one-time codes to send home.
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { KeyRound, Power, Printer, Send } from "lucide-react";
import { renderSignInSlips, type SignInSlip } from "@educore/pdf/browser";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { StatusBadge } from "@/components/ui/badge";
import { DataTable } from "@/components/ui/table";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/form";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";
import { useLevels } from "./setup";

type Kind = "parent" | "student";
interface AccountRow {
  id: string;
  userId: string | null;
  name: string;
  signInWith: string;
  detail: string;
  verified?: boolean;
  status: "not_invited" | "invited" | "code_expired" | "active" | "disabled";
}
export interface SlipsResult {
  slips: (SignInSlip & { smsQueued: boolean })[];
  skipped?: number;
}

const errorText = (e: unknown) => (isApiError(e) ? e.message : t("error.INTERNAL"));

export function PortalAccountsPage() {
  const { feature } = useSession();
  const [kind, setKind] = useState<Kind>("parent");
  const levels = useLevels();
  const sections = useMemo(
    () =>
      (levels.data?.data ?? []).flatMap((l) =>
        l.classes.flatMap((c) =>
          c.sections.map((s) => ({ ...s, level: l.name, studentSignIn: l.studentSignIn })),
        ),
      ),
    [levels.data],
  );
  const [sectionId, setSectionId] = useState("");
  useEffect(() => {
    if (!sectionId && sections[0]) setSectionId(sections[0].id);
  }, [sections, sectionId]);
  const section = sections.find((s) => s.id === sectionId);
  const tabs: { key: Kind; label: string }[] = [{ key: "parent", label: t("portalAcc.parents") }];
  if (feature("student_portal")) tabs.push({ key: "student", label: t("portalAcc.students") });

  return (
    <>
      <PageHeader title={t("nav.portalAccounts")} help={t("help.portalAccounts")} />
      <Card className="mb-5 p-4">
        <Field label={t("portalAcc.class")} required>
          {(p) => (
            <Select
              {...p}
              value={sectionId}
              onChange={(e) => setSectionId(e.target.value)}
              className="max-w-sm"
            >
              {(levels.data?.data ?? []).map((l) => (
                <optgroup key={l.id} label={l.name}>
                  {l.classes
                    .flatMap((c) => c.sections)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
      </Card>
      <Tabs tabs={tabs} value={kind} onChange={setKind}>
        {sectionId ? (
          kind === "student" && section && !section.studentSignIn ? (
            <Alert tone="info">{t("portalAcc.noStudentLevel")}</Alert>
          ) : (
            <AccountList kind={kind} sectionId={sectionId} />
          )
        ) : (
          <Skeleton className="h-40" />
        )}
      </Tabs>
    </>
  );
}

function AccountList({ kind, sectionId }: { kind: Kind; sectionId: string }) {
  const qc = useQueryClient();
  const toast = useToast();
  const key = ["portal-accounts", kind, sectionId];
  const q = useQuery({
    queryKey: key,
    queryFn: () => api.get<{ data: AccountRow[] }>(`/portal-accounts?kind=${kind}&sectionId=${sectionId}`),
  });
  const [slips, setSlips] = useState<SlipsResult | null>(null);
  const [confirmClass, setConfirmClass] = useState(false);
  const [turnOff, setTurnOff] = useState<AccountRow | null>(null);
  const refresh = () => qc.invalidateQueries({ queryKey: ["portal-accounts"] });

  const inviteOne = useMutation({
    mutationFn: (row: AccountRow) =>
      api.post<SlipsResult>(
        kind === "parent" ? `/guardians/${row.id}/portal-invite` : `/students/${row.id}/student-sign-in`,
      ),
    onSuccess: async (r) => {
      setSlips(r);
      await refresh();
    },
    onError: (e) => toast("danger", errorText(e)),
  });
  const inviteClass = useMutation({
    mutationFn: () =>
      api.post<SlipsResult>(
        kind === "parent"
          ? `/sections/${sectionId}/parent-invites`
          : `/sections/${sectionId}/student-sign-in`,
      ),
    onSuccess: async (r) => {
      setConfirmClass(false);
      setSlips(r);
      await refresh();
    },
    onError: (e) => {
      setConfirmClass(false);
      toast("danger", errorText(e));
    },
  });
  const access = useMutation({
    mutationFn: (v: { userId: string; to: "disable" | "enable" }) =>
      api.post(`/portal-accounts/${v.userId}/${v.to}`),
    onSuccess: async (_r, v) => {
      setTurnOff(null);
      toast("success", t(v.to === "disable" ? "staff.turnedOff" : "staff.turnedOn"));
      await refresh();
    },
    onError: (e) => {
      setTurnOff(null);
      toast("danger", errorText(e));
    },
  });

  if (q.isLoading) return <Skeleton className="h-60" />;
  if (q.error) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  const rows = q.data!.data;

  const action = (r: AccountRow) => {
    if (kind === "parent" && r.verified === false)
      return <span className="text-sm text-ink-soft">{t("portalAcc.notConfirmed")}</span>;
    if (r.status === "active")
      return (
        <Button
          size="sm"
          variant="ghost"
          icon={<Power className="h-4 w-4" aria-hidden />}
          onClick={() => setTurnOff(r)}
        >
          {t("staff.turnOff")}
        </Button>
      );
    if (r.status === "disabled")
      return (
        <Button
          size="sm"
          variant="secondary"
          loading={access.isPending}
          onClick={() => r.userId && access.mutate({ userId: r.userId, to: "enable" })}
        >
          {t("staff.turnOn")}
        </Button>
      );
    const label =
      r.status === "not_invited"
        ? kind === "parent"
          ? t("portalAcc.invite")
          : t("portalAcc.makeSlip")
        : t("portalAcc.newCode");
    return (
      <Button
        size="sm"
        variant={r.status === "not_invited" ? "primary" : "secondary"}
        icon={<KeyRound className="h-4 w-4" aria-hidden />}
        loading={inviteOne.isPending && inviteOne.variables?.id === r.id}
        onClick={() => inviteOne.mutate(r)}
      >
        {label}
      </Button>
    );
  };

  return (
    <>
      <Card>
        <div className="flex flex-wrap items-center justify-end gap-2 border-b border-surface-line p-4">
          <Button
            icon={<Send className="h-4 w-4" aria-hidden />}
            onClick={() => setConfirmClass(true)}
            disabled={!rows.length}
          >
            {kind === "parent" ? t("portalAcc.inviteClass") : t("portalAcc.slipsClass")}
          </Button>
        </div>
        {rows.length === 0 ? (
          <EmptyState title={t("portalAcc.empty")} />
        ) : (
          <DataTable
            rows={rows}
            rowKey={(r) => r.id}
            mobileTitle={(r) => r.name}
            columns={[
              {
                key: "name",
                header: t("students.name"),
                cell: (r) => <span className="font-semibold">{r.name}</span>,
                hideOnMobile: true,
              },
              {
                key: "detail",
                header: kind === "parent" ? t("portalAcc.children") : t("portalAcc.class"),
                cell: (r) => r.detail,
              },
              {
                key: "with",
                header: t("portalAcc.signInWith"),
                cell: (r) => <span className="font-mono text-xs">{r.signInWith}</span>,
              },
              { key: "st", header: t("status.label"), cell: (r) => <StatusBadge status={r.status} /> },
              { key: "act", header: <span className="sr-only">{t("action.more")}</span>, cell: action },
            ]}
          />
        )}
      </Card>
      <ConfirmDialog
        open={confirmClass}
        onOpenChange={setConfirmClass}
        message={kind === "parent" ? t("portalAcc.inviteClassConfirm") : t("portalAcc.slipsClassConfirm")}
        confirmLabel={kind === "parent" ? t("portalAcc.inviteClass") : t("portalAcc.slipsClass")}
        loading={inviteClass.isPending}
        onConfirm={() => inviteClass.mutate()}
      />
      <ConfirmDialog
        open={turnOff !== null}
        onOpenChange={(o) => !o && setTurnOff(null)}
        message={t("portalAcc.turnOffConfirm", { name: turnOff?.name ?? "" })}
        confirmLabel={t("staff.turnOff")}
        tone="danger"
        loading={access.isPending}
        onConfirm={() => turnOff?.userId && access.mutate({ userId: turnOff.userId, to: "disable" })}
      />
      {slips ? <SlipsDialog result={slips} onClose={() => setSlips(null)} /> : null}
    </>
  );
}

/** Shows new codes once and prints them as sign-in slips (four to an A4 page). */
export function SlipsDialog({ result, onClose }: { result: SlipsResult; onClose: () => void }) {
  const { me } = useSession();
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const withCode = result.slips.filter((s) => s.code);
  const html = useMemo(
    () =>
      renderSignInSlips({
        school: { name: me?.school?.name ?? "" },
        appUrl: window.location.host,
        slips: result.slips,
      }),
    [result, me],
  );
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={result.slips.length ? t("portalAcc.slipsTitle") : t("portalAcc.none")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.close")}
          </Button>
          {result.slips.length ? (
            <Button
              icon={<Printer className="h-4 w-4" aria-hidden />}
              onClick={() => frame?.contentWindow?.print()}
            >
              {t("portalAcc.printSlips")}
            </Button>
          ) : null}
        </>
      }
    >
      <div className="space-y-3">
        {result.slips.length ? (
          <p className="font-semibold">{t("portalAcc.slipsCount", { count: withCode.length })}</p>
        ) : null}
        {result.skipped ? (
          <p className="text-sm text-ink-soft">{t("portalAcc.skipped", { count: result.skipped })}</p>
        ) : null}
        {result.slips.length ? (
          <>
            <ul className="max-h-56 divide-y divide-surface-line overflow-y-auto rounded-lg border border-surface-line text-sm">
              {result.slips.map((s) => (
                <li key={s.signInWith} className="flex items-center justify-between gap-3 px-3 py-2">
                  <span>
                    <span className="font-semibold">{s.name}</span>
                    <span className="block text-ink-soft">{s.signInWith}</span>
                  </span>
                  <span className="font-mono font-bold tracking-widest">
                    {s.code ? `${s.code.slice(0, 4)} ${s.code.slice(4)}` : "—"}
                  </span>
                </li>
              ))}
            </ul>
            <p className="text-sm font-semibold text-warning-ink">{t("portalAcc.slipsOnce")}</p>
            <iframe
              ref={setFrame}
              title={t("pdf.slipTitle")}
              srcDoc={html}
              sandbox="allow-same-origin allow-modals"
              className="sr-only"
            />
          </>
        ) : null}
      </div>
    </Dialog>
  );
}
