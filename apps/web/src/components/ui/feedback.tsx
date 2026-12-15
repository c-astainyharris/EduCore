import type { ReactNode } from "react";
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from "lucide-react";
import { t } from "@/words";
import { isApiError } from "@/services/api";
import { Button } from "./button";
import { cn } from "./cn";

export function Spinner({ label = t("app.loading") }: { label?: string }) {
  return (
    <div role="status" className="flex items-center justify-center gap-2 py-10 text-ink-soft">
      <Loader2 className="h-5 w-5 animate-spin" aria-hidden />
      <span>{label}</span>
    </div>
  );
}

export function Skeleton({ className }: { className?: string }) {
  return <div className={cn("animate-pulse rounded-md bg-surface-muted", className)} aria-hidden />;
}

const tones = {
  info: { box: "bg-brand-50 border-brand-200 text-brand-800", icon: Info },
  success: { box: "bg-success-soft border-success/20 text-success-ink", icon: CheckCircle2 },
  warning: { box: "bg-warning-soft border-warning/30 text-warning-ink", icon: AlertTriangle },
  danger: { box: "bg-danger-soft border-danger/20 text-danger-ink", icon: XCircle },
} as const;

export function Alert({
  tone = "info",
  title,
  children,
  action,
}: {
  tone?: keyof typeof tones;
  title?: ReactNode;
  children?: ReactNode;
  action?: ReactNode;
}) {
  const Icon = tones[tone].icon;
  return (
    <div
      role={tone === "danger" ? "alert" : "status"}
      className={cn("flex items-start gap-3 rounded-lg border px-4 py-3", tones[tone].box)}
    >
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="flex-1 text-sm">
        {title ? <div className="font-semibold">{title}</div> : null}
        {children}
      </div>
      {action}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  action,
}: {
  icon?: ReactNode;
  title: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 px-6 py-12 text-center">
      {icon ? <div className="rounded-full bg-surface-muted p-3 text-ink-soft">{icon}</div> : null}
      <p className="max-w-sm text-ink-soft">{title}</p>
      {action}
    </div>
  );
}

/** Plain error with "Try again" and the request ID under "Show details" (18.3). */
export function ErrorState({ error, onRetry }: { error: unknown; onRetry?: () => void }) {
  const message = isApiError(error) ? error.message : t("error.INTERNAL");
  const requestId = isApiError(error) ? error.requestId : undefined;
  return (
    <Alert
      tone="danger"
      title={message}
      action={
        onRetry ? (
          <Button size="sm" variant="secondary" onClick={onRetry}>
            {t("action.tryAgain")}
          </Button>
        ) : null
      }
    >
      {requestId ? (
        <details className="mt-1 text-xs">
          <summary className="cursor-pointer">{t("action.showDetails")}</summary>
          <code>
            {isApiError(error) ? error.code : ""} · {requestId}
          </code>
        </details>
      ) : null}
    </Alert>
  );
}
