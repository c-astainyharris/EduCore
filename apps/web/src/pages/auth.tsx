import { useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Eye, EyeOff, KeyRound, LogIn, School } from "lucide-react";
import QRCode from "qrcode";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { AuthLayout } from "@/layouts/AuthLayout";
import { Button } from "@/components/ui/button";
import { Field, Input } from "@/components/ui/form";
import { Alert, Spinner } from "@/components/ui/feedback";
import { markSignedIn } from "@/offline/sync";

type Variant = "staff" | "parent" | "student";

const COPY: Record<
  Variant,
  {
    title: Parameters<typeof t>[0];
    help: Parameters<typeof t>[0];
    label: Parameters<typeof t>[0];
    hint: Parameters<typeof t>[0];
  }
> = {
  staff: {
    title: "auth.signInTitle",
    help: "auth.signInHelp",
    label: "auth.phoneOrEmail",
    hint: "auth.phoneOrEmailHint",
  },
  parent: {
    title: "auth.parentSignIn",
    help: "auth.parentSignInHelp",
    label: "auth.phoneOrEmail",
    hint: "auth.phoneOrEmailHint",
  },
  student: {
    title: "auth.studentSignIn",
    help: "auth.studentSignInHelp",
    label: "auth.studentNumber",
    hint: "auth.studentNumberHint",
  },
};

interface LoginResponse {
  mfaRequired: boolean;
  needsSchoolChoice: boolean;
  isPortal: boolean;
}

export function SignInPage({ variant = "staff" }: { variant?: Variant }) {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [identifier, setIdentifier] = useState("");
  const [password, setPassword] = useState("");
  const [show, setShow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const c = COPY[variant];

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const r = await api.post<LoginResponse>("/auth/login", { identifier, password });
      markSignedIn();
      await qc.invalidateQueries({ queryKey: ["me"] });
      navigate(
        r.mfaRequired ? "/security-code" : r.needsSchoolChoice ? "/choose-school" : r.isPortal ? "/p" : "/",
      );
    } catch (err) {
      setError(isApiError(err) ? err.message : t("error.INTERNAL"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthLayout
      title={t(c.title)}
      schoolTitle={variant === "staff" ? (school) => t("site.signInTo", { school }) : undefined}
      help={t(c.help)}
      footer={
        <div className="flex flex-col gap-2">
          {variant !== "parent" ? (
            <Link className="font-semibold text-action hover:underline" to="/parent/sign-in">
              {t("auth.areYouParent")} {t("auth.parentSignIn")}
            </Link>
          ) : null}
          {variant !== "student" ? (
            <Link className="font-semibold text-action hover:underline" to="/student/sign-in">
              {t("auth.areYouStudent")} {t("auth.studentSignIn")}
            </Link>
          ) : null}
          {variant !== "staff" ? (
            <Link className="font-semibold text-action hover:underline" to="/sign-in">
              {t("auth.staffSignIn")}
            </Link>
          ) : null}
          <Link className="text-ink-soft hover:underline" to="/account-setup">
            {t("auth.setup")}
          </Link>
        </div>
      }
    >
      <form onSubmit={submit} className="space-y-4" noValidate>
        {error ? <Alert tone="danger">{error}</Alert> : null}
        <Field label={t(c.label)} hint={t(c.hint)} required>
          {(p) => (
            <Input
              {...p}
              autoComplete="username"
              inputMode={variant === "student" ? "text" : "tel"}
              value={identifier}
              onChange={(e) => setIdentifier(e.target.value)}
              required
            />
          )}
        </Field>
        <Field label={t("auth.password")} required>
          {(p) => (
            <div className="relative">
              <Input
                {...p}
                type={show ? "text" : "password"}
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                className="pr-12"
              />
              <button
                type="button"
                onClick={() => setShow((s) => !s)}
                className="absolute inset-y-0 right-0 flex items-center px-3 text-ink-soft"
                aria-label={t("auth.showPassword")}
              >
                {show ? <EyeOff className="h-5 w-5" aria-hidden /> : <Eye className="h-5 w-5" aria-hidden />}
              </button>
            </div>
          )}
        </Field>
        <Button
          type="submit"
          className="w-full"
          size="lg"
          loading={busy}
          icon={<LogIn className="h-5 w-5" aria-hidden />}
        >
          {t("auth.signIn")}
        </Button>
        {variant === "parent" ? (
          <Link className="block text-sm font-semibold text-action hover:underline" to="/forgot-password">
            {t("auth.forgotLink")}
          </Link>
        ) : (
          <p className="text-sm text-ink-soft">{t("auth.forgotPassword")}</p>
        )}
      </form>
    </AuthLayout>
  );
}

export function SecurityCodePage() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [enroll, setEnroll] = useState<{ secret: string; otpauthUri: string } | null>(null);
  const [alreadyEnrolled, setAlreadyEnrolled] = useState(false);
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [qr, setQr] = useState<string | null>(null);
  const [recovery, setRecovery] = useState<string[] | null>(null);

  useEffect(() => {
    if (!enroll) return;
    let live = true;
    QRCode.toDataURL(enroll.otpauthUri, { margin: 1, width: 192 })
      .then((url) => {
        if (live) setQr(url);
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [enroll]);

  const startEnroll = async () => {
    try {
      setEnroll(await api.post<{ secret: string; otpauthUri: string }>("/auth/mfa/enroll"));
    } catch (e) {
      // Already set up: say so instead of doing nothing.
      if (isApiError(e) && e.code === "INVALID_STATE") setAlreadyEnrolled(true);
      else setError(isApiError(e) ? e.message : t("error.INTERNAL"));
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const r = await api.post<{ recoveryCodes?: string[] }>("/auth/mfa", { code });
      if (r.recoveryCodes) {
        setRecovery(r.recoveryCodes);
        return;
      }
      await qc.invalidateQueries({ queryKey: ["me"] });
      navigate("/");
    } catch (err) {
      setError(isApiError(err) ? err.message : t("error.INTERNAL"));
    } finally {
      setBusy(false);
    }
  };

  if (recovery) {
    return (
      <AuthLayout title={t("auth.recoveryTitle")} help={t("auth.recoveryHelp")}>
        <ul className="grid grid-cols-2 gap-2 rounded-lg bg-surface-muted p-4 font-mono text-sm">
          {recovery.map((c) => (
            <li key={c}>{c}</li>
          ))}
        </ul>
        <Button
          className="mt-6 w-full"
          onClick={async () => {
            await qc.invalidateQueries({ queryKey: ["me"] });
            navigate("/");
          }}
        >
          {t("action.next")}
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t("auth.securityCode")} help={t("auth.securityCodeHelp")}>
      <form onSubmit={submit} className="space-y-4">
        {error ? <Alert tone="danger">{error}</Alert> : null}
        {alreadyEnrolled ? <Alert tone="info">{t("auth.alreadyEnrolled")}</Alert> : null}
        {enroll ? (
          <Alert tone="info" title={t("auth.enrollTitle")}>
            <p>{t("auth.enrollHelp")}</p>
            {qr ? (
              <figure className="mt-2">
                <img
                  src={qr}
                  alt={t("auth.enrollQr")}
                  className="h-44 w-44 rounded-lg bg-white p-2"
                />
                <figcaption className="mt-1 text-xs text-slate-500">{t("auth.enrollQr")}</figcaption>
              </figure>
            ) : null}
            <a
              href={enroll.otpauthUri}
              className="mt-2 inline-block text-sm font-medium text-brand-700 underline"
            >
              {t("auth.enrollLink")}
            </a>
            <code className="mt-2 block break-all rounded bg-white px-2 py-1 font-mono text-xs">
              {enroll.secret}
            </code>
          </Alert>
        ) : null}
        <Field
          label={t("auth.securityCode")}
          required
          hint={recoveryMode ? t("auth.recoveryCodeHint") : undefined}
        >
          {(p) => (
            <Input
              {...p}
              inputMode={recoveryMode ? "text" : "numeric"}
              autoComplete="one-time-code"
              maxLength={recoveryMode ? 12 : 6}
              value={code}
              onChange={(e) =>
                setCode(recoveryMode ? e.target.value : e.target.value.replace(/\D/g, ""))
              }
              className={
                recoveryMode ? "font-mono" : "text-center text-2xl tracking-[0.5em]"
              }
            />
          )}
        </Field>
        <Button
          type="button"
          variant="link"
          onClick={() => {
            setRecoveryMode(!recoveryMode);
            setCode("");
            setError(null);
          }}
        >
          {recoveryMode ? t("auth.useAppCode") : t("auth.useRecoveryCode")}
        </Button>
        <Button
          type="submit"
          className="w-full"
          size="lg"
          loading={busy}
          icon={<KeyRound className="h-5 w-5" aria-hidden />}
        >
          {t("action.next")}
        </Button>
        {!enroll && !alreadyEnrolled && !recoveryMode ? (
          <Button type="button" variant="link" onClick={startEnroll}>
            {t("auth.enrollStart")}
          </Button>
        ) : null}
      </form>
    </AuthLayout>
  );
}

export function ChooseSchoolPage() {
  const { me, loading } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  useEffect(() => {
    if (!loading && !me) navigate("/sign-in");
  }, [loading, me, navigate]);
  if (!me) return <Spinner />;
  const choose = async (schoolId: string) => {
    setBusy(schoolId);
    await api.post("/auth/active-school", { schoolId });
    await qc.invalidateQueries({ queryKey: ["me"] });
    navigate(me.session.isPortal ? "/p" : "/");
  };
  return (
    <AuthLayout title={t("auth.chooseSchool")} help={t("auth.chooseSchoolHelp")}>
      <ul className="space-y-2">
        {me.schools.map((s) => (
          <li key={s.id}>
            <Button
              variant="secondary"
              className="h-auto w-full justify-start py-3 text-left"
              loading={busy === s.id}
              onClick={() => choose(s.id)}
              icon={<School className="h-5 w-5 text-brand" aria-hidden />}
            >
              <span>
                <span className="block font-semibold">{s.name}</span>
                <span className="block text-sm font-normal text-ink-soft">{s.code}</span>
              </span>
            </Button>
          </li>
        ))}
      </ul>
    </AuthLayout>
  );
}

export function AccountSetupPage() {
  const [identifier, setIdentifier] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== again) return setError(t("auth.passwordsDoNotMatch"));
    setBusy(true);
    try {
      await api.post("/auth/activate", { identifier, code: code.replace(/\s/g, ""), password });
      setDone(true);
    } catch (err) {
      setError(isApiError(err) ? err.message : t("error.INTERNAL"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthLayout
      title={t("auth.setup")}
      help={t("auth.setupHelp")}
      footer={
        <Link className="font-semibold text-action hover:underline" to="/sign-in">
          {t("auth.signIn")}
        </Link>
      }
    >
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">{t("auth.setupDone")}</Alert>
          <Button asChild className="w-full" size="lg">
            <Link to="/sign-in">{t("auth.signIn")}</Link>
          </Button>
        </div>
      ) : (
        <form onSubmit={submit} className="space-y-4">
          {error ? <Alert tone="warning">{error}</Alert> : null}
          <Field label={t("auth.phoneOrEmail")} hint={t("auth.setupWho")} required>
            {(p) => <Input {...p} value={identifier} onChange={(e) => setIdentifier(e.target.value)} />}
          </Field>
          <Field label={t("auth.setupCode")} required>
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                autoComplete="one-time-code"
                className="font-mono tracking-widest"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("auth.newPassword")} hint={t("auth.newPasswordHint")} required>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("auth.confirmPassword")} required>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" className="w-full" size="lg" loading={busy}>
            {t("action.save")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}

/** AUTH-10: a parent gets a password code by SMS, then chooses a new password with it. */
export function ForgotPasswordPage() {
  const [phone, setPhone] = useState("");
  const [sent, setSent] = useState(false);
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [again, setAgain] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const request = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      await api.post("/auth/reset/sms-request", { phone });
      setSent(true);
    } catch (err) {
      setError(isApiError(err) ? err.message : t("error.INTERNAL"));
    } finally {
      setBusy(false);
    }
  };
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (password !== again) return setError(t("auth.passwordsDoNotMatch"));
    setBusy(true);
    try {
      await api.post("/auth/activate", { identifier: phone, code: code.replace(/\s/g, ""), password });
      setDone(true);
    } catch (err) {
      setError(isApiError(err) ? err.message : t("error.INTERNAL"));
    } finally {
      setBusy(false);
    }
  };
  return (
    <AuthLayout
      title={t("auth.forgotTitle")}
      help={sent ? t("auth.forgotSent") : t("auth.forgotHelp")}
      footer={
        <div className="flex flex-col gap-2">
          <Link className="font-semibold text-action hover:underline" to="/parent/sign-in">
            {t("auth.parentSignIn")}
          </Link>
          <span>{t("auth.forgotStaff")}</span>
        </div>
      }
    >
      {done ? (
        <div className="space-y-4">
          <Alert tone="success">{t("auth.setupDone")}</Alert>
          <Button asChild className="w-full" size="lg">
            <Link to="/parent/sign-in">{t("auth.signIn")}</Link>
          </Button>
        </div>
      ) : !sent ? (
        <form onSubmit={request} className="space-y-4">
          {error ? <Alert tone="warning">{error}</Alert> : null}
          <Field label={t("staff.phone")} hint={t("staff.phoneHint")} required>
            {(p) => (
              <Input
                {...p}
                inputMode="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            )}
          </Field>
          <Button
            type="submit"
            className="w-full"
            size="lg"
            loading={busy}
            disabled={phone.trim().length < 7}
          >
            {t("auth.forgotSend")}
          </Button>
        </form>
      ) : (
        <form onSubmit={save} className="space-y-4">
          {error ? <Alert tone="warning">{error}</Alert> : null}
          <Field label={t("auth.smsCode")} required>
            {(p) => (
              <Input
                {...p}
                inputMode="numeric"
                autoComplete="one-time-code"
                className="font-mono tracking-widest"
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("auth.newPassword")} hint={t("auth.newPasswordHint")} required>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("auth.confirmPassword")} required>
            {(p) => (
              <Input
                {...p}
                type="password"
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
              />
            )}
          </Field>
          <Button type="submit" className="w-full" size="lg" loading={busy}>
            {t("action.save")}
          </Button>
        </form>
      )}
    </AuthLayout>
  );
}
