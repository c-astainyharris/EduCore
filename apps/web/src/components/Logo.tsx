import { t } from "@/words";

export function LogoMark({ className = "h-9 w-9" }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 36 36" aria-hidden>
      <rect width="36" height="36" rx="8" fill="#102A43" />
      <path d="M9 11.5C9 10.67 9.67 10 10.5 10H17.5V26H10.5C9.67 26 9 25.33 9 24.5V11.5Z" fill="#FFFFFF" />
      <path
        d="M18.5 10H25.5C26.33 10 27 10.67 27 11.5V24.5C27 25.33 26.33 26 25.5 26H18.5V10Z"
        fill="#15803D"
      />
    </svg>
  );
}

export function Logo({ light = false }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <LogoMark />
      <div className="leading-tight">
        <div className={`text-lg font-bold ${light ? "text-white" : "text-brand"}`}>{t("app.name")}</div>
        <div className={`text-xs ${light ? "text-white/70" : "text-ink-soft"}`}>{t("app.tagline")}</div>
      </div>
    </div>
  );
}
