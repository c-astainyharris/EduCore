// My account: change your own password (AUTH-02, AUTH-09). Other devices are signed out;
// this one stays signed in with a new session.
import { useState, type FormEvent } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { KeyRound, ShieldCheck, Eye } from "lucide-react";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Alert } from "@/components/ui/feedback";
import { useToast } from "@/components/ui/toast";

export function AccountPage() {
  const { me } = useSession();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [mismatch, setMismatch] = useState(false);

  const change = useMutation({
    mutationFn: () => api.post<{ ok: true }>("/auth/password", { current, next }),
    onSuccess: () => {
      setCurrent("");
      setNext("");
      setRepeat("");
      toast("success", t("account.changed"));
    },
  });
  const fields = isApiError(change.error) ? (change.error.fields ?? {}) : {};
  const general = isApiError(change.error) && !change.error.fields ? change.error.message : null;

  // Spare sign-in codes (AUTH-09): existing codes require the account password to reveal.
  const codes = useQuery({
    queryKey: ["recovery-codes"],
    queryFn: () => api.get<{ enabled: boolean; unused: number }>("/auth/mfa/recovery-codes"),
    enabled: !!me?.user.mfaEnabled,
  });
  const [codePassword, setCodePassword] = useState("");
  const [made, setMade] = useState<string[] | null>(null);
  const makeCodes = useMutation({
    mutationFn: () =>
      api.post<{ recoveryCodes: string[] }>("/auth/mfa/recovery-codes", { password: codePassword }),
    onSuccess: async (r) => {
      setMade(r.recoveryCodes);
      setCodePassword("");
      await codes.refetch();
      toast("success", t("account.recoveryMade"));
    },
  });
  const viewCodes = useMutation({
    mutationFn: () =>
      api.post<{ recoveryCodes: string[] }>("/auth/mfa/recovery-codes/view", { password: codePassword }),
    onSuccess: async (r) => {
      setMade(r.recoveryCodes);
      setCodePassword("");
      toast("success", t("account.recoveryViewed"));
    },
  });
  const codeError = isApiError(makeCodes.error) ? makeCodes.error.message : null;
  const viewError = isApiError(viewCodes.error) ? viewCodes.error.message : null;

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (next !== repeat) return setMismatch(true);
    setMismatch(false);
    change.mutate();
  };

  return (
    <>
      <PageHeader title={t("account.title")} help={me?.user.fullName} />
      <Card className="max-w-xl">
        <CardHeader title={t("account.changePassword")} />
        <CardBody>
          <p className="mb-4 text-sm text-ink-soft">{t("account.changePasswordHelp")}</p>
          <form className="grid gap-4" onSubmit={submit} noValidate>
            <Field label={t("account.current")} error={fields.current} required>
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete="current-password"
                  value={current}
                  onChange={(e) => setCurrent(e.target.value)}
                />
              )}
            </Field>
            <Field label={t("account.next")} hint={t("account.nextHint")} error={fields.next} required>
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete="new-password"
                  value={next}
                  onChange={(e) => setNext(e.target.value)}
                />
              )}
            </Field>
            <Field label={t("account.repeat")} error={mismatch ? t("account.notSame") : undefined} required>
              {(p) => (
                <Input
                  {...p}
                  type="password"
                  autoComplete="new-password"
                  value={repeat}
                  onChange={(e) => setRepeat(e.target.value)}
                />
              )}
            </Field>
            {general ? <Alert tone="danger">{general}</Alert> : null}
            <div>
              <Button
                type="submit"
                icon={<KeyRound className="h-4 w-4" aria-hidden />}
                loading={change.isPending}
                disabled={!current || !next || !repeat}
              >
                {t("account.changePassword")}
              </Button>
            </div>
          </form>
        </CardBody>
      </Card>
      {me?.user.mfaEnabled ? (
        <Card className="mt-5 max-w-xl">
          <CardHeader title={t("account.recoveryCodes")} />
          <CardBody>
            <p className="mb-4 text-sm text-ink-soft">{t("account.recoveryCodesHelp")}</p>
            {made ? (
              <>
                <Alert tone="warning">{t("account.recoveryShowOnce")}</Alert>
                <ul className="mt-3 grid grid-cols-2 gap-2 rounded-lg bg-surface-muted p-4 font-mono text-sm">
                  {made.map((c) => (
                    <li key={c}>{c}</li>
                  ))}
                </ul>
              </>
            ) : (
              <>
                <form
                  className="flex flex-wrap items-end gap-3"
                  onSubmit={(e) => {
                    e.preventDefault();
                    makeCodes.mutate();
                  }}
                >
                  <div className="min-w-56 flex-1">
                    <Field label={t("account.current")} required>
                      {(p) => (
                        <Input
                          {...p}
                          type="password"
                          autoComplete="current-password"
                          value={codePassword}
                          onChange={(e) => setCodePassword(e.target.value)}
                        />
                      )}
                    </Field>
                  </div>
                  <Button
                    type="submit"
                    variant="secondary"
                    icon={<ShieldCheck className="h-4 w-4" aria-hidden />}
                    loading={makeCodes.isPending}
                    disabled={!codePassword}
                  >
                    {t("account.newRecoveryCodes")}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    icon={<Eye className="h-4 w-4" aria-hidden />}
                    loading={viewCodes.isPending}
                    disabled={!codePassword}
                    onClick={() => viewCodes.mutate()}
                  >
                    View codes
                  </Button>
                </form>
              </>
            )}
            {codeError ? <Alert tone="danger">{codeError}</Alert> : null}
            {viewError ? <Alert tone="danger">{viewError}</Alert> : null}
            {!made && codes.data ? (
              <p className="mt-3 text-sm text-ink-soft">
                {t("account.recoveryUnused", { count: codes.data.unused })}
              </p>
            ) : null}
          </CardBody>
        </Card>
      ) : null}
    </>
  );
}
