import type { ReactNode } from "react";
import { CheckCircle2, Circle, Clock, RotateCcw, XCircle } from "lucide-react";
import { isWordKey } from "@educore/shared";
import { t } from "@/words";
import { cn } from "./cn";

const tone = {
  neutral: "bg-surface-muted text-ink-soft border-surface-line",
  info: "bg-brand-50 text-brand-700 border-brand-200",
  success: "bg-success-soft text-success-ink border-success/20",
  warning: "bg-warning-soft text-warning-ink border-warning/30",
  danger: "bg-danger-soft text-danger-ink border-danger/20",
} as const;

export function Badge({
  children,
  variant = "neutral",
  icon,
}: {
  children: ReactNode;
  variant?: keyof typeof tone;
  icon?: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-xs font-semibold",
        tone[variant],
      )}
    >
      {icon}
      {children}
    </span>
  );
}

const STATUS: Record<string, { variant: keyof typeof tone; icon: typeof Circle }> = {
  present: { variant: "success", icon: CheckCircle2 },
  absent: { variant: "danger", icon: XCircle },
  late: { variant: "warning", icon: Clock },
  excused: { variant: "info", icon: Circle },
  draft: { variant: "neutral", icon: Circle },
  submitted: { variant: "info", icon: Clock },
  returned: { variant: "warning", icon: RotateCcw },
  released: { variant: "success", icon: CheckCircle2 },
  unverified: { variant: "warning", icon: Clock },
  verified: { variant: "success", icon: CheckCircle2 },
  reversed: { variant: "danger", icon: XCircle },
  issued: { variant: "warning", icon: Circle },
  partly_paid: { variant: "info", icon: Clock },
  paid: { variant: "success", icon: CheckCircle2 },
  void: { variant: "neutral", icon: XCircle },
  requested: { variant: "warning", icon: Clock },
  approved: { variant: "success", icon: CheckCircle2 },
  rejected: { variant: "danger", icon: XCircle },
  on: { variant: "success", icon: CheckCircle2 },
  read_only: { variant: "warning", icon: Clock },
  off: { variant: "neutral", icon: Circle },
  current: { variant: "success", icon: CheckCircle2 },
  planned: { variant: "neutral", icon: Circle },
  closed: { variant: "neutral", icon: Circle },
  queued: { variant: "warning", icon: Clock },
  sent: { variant: "success", icon: CheckCircle2 },
  delivered: { variant: "success", icon: CheckCircle2 },
  failed: { variant: "danger", icon: XCircle },
  cancelled: { variant: "neutral", icon: XCircle },
  submit: { variant: "info", icon: Clock },
  return: { variant: "warning", icon: RotateCcw },
  release: { variant: "success", icon: CheckCircle2 },
  active: { variant: "success", icon: CheckCircle2 },
  disabled: { variant: "neutral", icon: XCircle },
  not_invited: { variant: "neutral", icon: Circle },
  invited: { variant: "info", icon: Clock },
  code_expired: { variant: "warning", icon: Clock },
  transferred: { variant: "neutral", icon: Circle },
  withdrawn: { variant: "neutral", icon: Circle },
  graduated: { variant: "success", icon: CheckCircle2 },
  deceased: { variant: "neutral", icon: Circle },
};

/** Status is never shown by colour alone: every badge has an icon and words (16.2). */
export function StatusBadge({ status }: { status: string }) {
  const s = STATUS[status] ?? { variant: "neutral" as const, icon: Circle };
  const Icon = s.icon;
  return (
    <Badge variant={s.variant} icon={<Icon className="h-3.5 w-3.5" aria-hidden />}>
      {isWordKey(`status.${status}`) ? t(`status.${status}` as never) : status.replace(/_/g, " ")}
    </Badge>
  );
}
