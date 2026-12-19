// The school's sign-in page (D72; docs/domain-management.md section 6): approved layout, colour,
// welcome text, motto and logo, with a live preview made by the same component as the real page.
import { useEffect, useMemo, useState, type ChangeEvent, type FormEvent } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ImageUp, Trash2 } from "lucide-react";
import {
  BRAND_COLOR_KEYS,
  BRAND_COLORS,
  LOGIN_TEMPLATES,
  LOGO_MAX_BYTES,
  type LoginBranding,
} from "@educore/shared";
import { t, type WordKey } from "@/words";
import { api, isApiError } from "@/services/api";
import { PageHeader } from "@/components/ui/page";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Textarea } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { LoginBrand } from "@/components/LoginBrand";

interface BrandingView {
  branding: LoginBranding;
  school: { name: string; motto: string | null; hasLogo: boolean };
  addresses: { address: string; status: "active" | "disabled"; primary: boolean }[];
}

const readAsBase64 = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ""));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });

export function BrandingPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({ queryKey: ["branding"], queryFn: () => api.get<BrandingView>("/school/branding") });
  const [draft, setDraft] = useState<LoginBranding | null>(null);
  const [reason, setReason] = useState("");
  const [logoReason, setLogoReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [logoKey, setLogoKey] = useState(0);

  useEffect(() => {
    if (q.data && !draft) setDraft(q.data.branding);
  }, [q.data, draft]);

  const refresh = async () => {
    await qc.invalidateQueries({ queryKey: ["branding"] });
    // The sign-in page of this address reads the same branding.
    await qc.invalidateQueries({ queryKey: ["site"] });
  };
  const save = useMutation({
    mutationFn: () => api.put("/school/branding", { ...draft, reason }),
    onSuccess: async () => {
      toast("success", t("branding.saved"));
      setReason("");
      setError(null);
      await refresh();
    },
    onError: (e) => setError(isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  const uploadLogo = useMutation({
    mutationFn: async (file: File) =>
      api.post("/school/branding/logo", { data: await readAsBase64(file), reason: logoReason }),
    onSuccess: async () => {
      toast("success", t("branding.logoSaved"));
      setLogoKey((k) => k + 1);
      await refresh();
    },
    onError: (e) => setError(isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  const removeLogo = useMutation({
    mutationFn: () => api.post("/school/branding/logo/remove", { reason: logoReason }),
    onSuccess: async () => {
      toast("success", t("branding.logoRemoved"));
      await refresh();
    },
    onError: (e) => setError(isApiError(e) ? e.message : t("error.INTERNAL")),
  });

  const preview = useMemo(() => {
    if (!q.data || !draft) return null;
    return {
      ...draft,
      name: q.data.school.name,
      motto: draft.showMotto ? q.data.school.motto : null,
      hasLogo: q.data.school.hasLogo,
    };
  }, [q.data, draft]);

  if (q.isPending)
    return (
      <div className="space-y-4">
        <Skeleton className="h-10 w-64" />
        <Skeleton className="h-96" />
      </div>
    );
  if (q.isError) return <ErrorState error={q.error} onRetry={() => void q.refetch()} />;
  if (!draft || !preview) return null;

  const set = <K extends keyof LoginBranding>(k: K, v: LoginBranding[K]) => setDraft({ ...draft, [k]: v });
  const onFile = (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > LOGO_MAX_BYTES) {
      setError(t("branding.logoTooBig"));
      return;
    }
    uploadLogo.mutate(f);
  };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate();
  };
  const primary = q.data.addresses.find((a) => a.primary && a.status === "active");
  // The logo is served from this school's own address; on the platform address there is none.
  const logoSrc = q.data.school.hasLogo && window.location.hostname === primary?.address ? undefined : null;

  return (
    <div>
      <PageHeader title={t("branding.title")} help={t("branding.help")} />
      {error ? (
        <div className="mb-4">
          <Alert tone="danger">{error}</Alert>
        </div>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-2">
        <div className="space-y-6">
          <Card className="p-5">
            <h2 className="font-semibold">{t("branding.address")}</h2>
            <p className="mt-1 text-sm text-ink-soft">{t("branding.addressHelp")}</p>
            {q.data.addresses.length ? (
              <ul className="mt-3 space-y-1">
                {q.data.addresses.map((a) => (
                  <li key={a.address} className="flex items-center gap-2">
                    <span className="font-mono text-sm" data-testid="school-address">
                      {a.address}
                    </span>
                    <Badge variant={a.status === "active" ? "success" : "neutral"}>
                      {t(`domains.status.${a.status}` as WordKey)}
                    </Badge>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-3 text-sm">{t("branding.noAddress")}</p>
            )}
          </Card>

          <Card className="p-5">
            <form onSubmit={submit} className="space-y-5" noValidate>
              <fieldset>
                <legend className="font-semibold">{t("branding.layout")}</legend>
                <div
                  className="mt-2 grid gap-2 sm:grid-cols-3"
                  role="radiogroup"
                  aria-label={t("branding.layout")}
                >
                  {LOGIN_TEMPLATES.map((tpl) => (
                    <button
                      key={tpl}
                      type="button"
                      role="radio"
                      aria-checked={draft.template === tpl}
                      onClick={() => set("template", tpl)}
                      className={`min-h-[44px] rounded-lg border p-3 text-left ${draft.template === tpl ? "border-action ring-2 ring-action" : "border-surface-line"}`}
                    >
                      <span className="block font-semibold">{t(`branding.layout.${tpl}` as WordKey)}</span>
                      <span className="block text-xs text-ink-soft">
                        {t(`branding.layout.${tpl}Help` as WordKey)}
                      </span>
                    </button>
                  ))}
                </div>
              </fieldset>
              <fieldset>
                <legend className="font-semibold">{t("branding.color")}</legend>
                <div className="mt-2 flex flex-wrap gap-2" role="radiogroup" aria-label={t("branding.color")}>
                  {BRAND_COLOR_KEYS.map((c) => (
                    <button
                      key={c}
                      type="button"
                      role="radio"
                      aria-checked={draft.color === c}
                      aria-label={t(`branding.color.${c}` as WordKey)}
                      title={t(`branding.color.${c}` as WordKey)}
                      onClick={() => set("color", c)}
                      className="flex h-11 w-11 items-center justify-center rounded-full ring-offset-2"
                      style={{
                        background: BRAND_COLORS[c],
                        boxShadow:
                          draft.color === c ? `0 0 0 3px #FFFFFF, 0 0 0 5px ${BRAND_COLORS[c]}` : undefined,
                      }}
                    >
                      {draft.color === c ? <Check className="h-5 w-5 text-white" aria-hidden /> : null}
                    </button>
                  ))}
                </div>
              </fieldset>
              <Field label={t("branding.welcomeTitle")} hint={t("branding.welcomeTitleHint")}>
                {(p) => (
                  <Input
                    {...p}
                    maxLength={60}
                    value={draft.welcomeTitle ?? ""}
                    onChange={(e) => set("welcomeTitle", e.target.value || null)}
                  />
                )}
              </Field>
              <Field label={t("branding.welcomeMessage")} hint={t("branding.welcomeMessageHint")}>
                {(p) => (
                  <Textarea
                    {...p}
                    maxLength={300}
                    rows={3}
                    value={draft.welcomeMessage ?? ""}
                    onChange={(e) => set("welcomeMessage", e.target.value || null)}
                  />
                )}
              </Field>
              <label className="flex min-h-[44px] items-center gap-3">
                <input
                  type="checkbox"
                  className="h-5 w-5"
                  checked={draft.showMotto}
                  onChange={(e) => set("showMotto", e.target.checked)}
                />
                {t("branding.showMotto")}
              </label>
              <Field label={t("form.reason")} hint={t("branding.reasonHint")} required>
                {(p) => <Input {...p} value={reason} onChange={(e) => setReason(e.target.value)} required />}
              </Field>
              <Button type="submit" loading={save.isPending} disabled={reason.trim().length < 5}>
                {t("action.save")}
              </Button>
            </form>
          </Card>

          <Card className="p-5">
            <h2 className="font-semibold">{t("branding.logo")}</h2>
            <p className="mt-1 text-sm text-ink-soft">{t("branding.logoHelp")}</p>
            <div className="mt-3 space-y-3">
              <Field label={t("form.reason")} hint={t("branding.reasonHint")} required>
                {(p) => <Input {...p} value={logoReason} onChange={(e) => setLogoReason(e.target.value)} />}
              </Field>
              <div className="flex flex-wrap gap-2">
                <label
                  className={`btn btn-secondary inline-flex min-h-[44px] cursor-pointer items-center gap-2 rounded-lg border border-surface-line px-4 ${logoReason.trim().length < 5 ? "pointer-events-none opacity-50" : ""}`}
                >
                  <ImageUp className="h-5 w-5" aria-hidden />
                  {t("branding.logoUpload")}
                  <input
                    key={logoKey}
                    type="file"
                    accept="image/png,image/jpeg"
                    className="sr-only"
                    onChange={onFile}
                    disabled={logoReason.trim().length < 5}
                  />
                </label>
                {q.data.school.hasLogo ? (
                  <Button
                    variant="secondary"
                    icon={<Trash2 className="h-5 w-5" aria-hidden />}
                    loading={removeLogo.isPending}
                    disabled={logoReason.trim().length < 5}
                    onClick={() => removeLogo.mutate()}
                  >
                    {t("branding.logoRemove")}
                  </Button>
                ) : null}
              </div>
            </div>
          </Card>
        </div>

        <div>
          <h2 className="mb-2 font-semibold">{t("branding.preview")}</h2>
          <div
            className="overflow-hidden rounded-xl border border-surface-line"
            data-testid="branding-preview"
            aria-hidden
          >
            <div className="pointer-events-none">
              <LoginBrand brand={preview} logoSrc={logoSrc} preview>
                <div className="card p-6">
                  <p className="text-2xl font-bold">{t("site.signInTo", { school: preview.name })}</p>
                  <div className="mt-4 h-10 rounded-md border border-surface-line bg-white" />
                  <div className="mt-3 h-10 rounded-md border border-surface-line bg-white" />
                  <div className="mt-4 h-11 rounded-md bg-action" />
                </div>
              </LoginBrand>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
