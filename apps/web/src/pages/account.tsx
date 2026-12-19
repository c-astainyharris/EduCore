// My account: change your own password (AUTH-02, AUTH-09). Other devices are signed out;
// this one stays signed in with a new session.
import { useState, type FormEvent } from "react";
import { useMutation } from "@tanstack/react-query";
import { KeyRound } from "lucide-react";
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
    </>
  );
}
