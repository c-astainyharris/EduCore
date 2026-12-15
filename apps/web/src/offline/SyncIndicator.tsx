import { useEffect, useState } from "react";
import { CloudOff, CloudUpload, Check } from "lucide-react";
import { t } from "@/words";
import { onSyncStatus, type SyncStatus } from "./sync";

export function SyncIndicator() {
  const [s, setS] = useState<SyncStatus | null>(null);
  useEffect(() => onSyncStatus(setS), []);
  if (!s) return null;
  const waiting = s.pending + s.conflicts + s.failed;
  if (waiting === 0) {
    return (
      <span className="hidden items-center gap-1 text-xs text-ink-faint sm:flex">
        <Check className="h-4 w-4" aria-hidden />
        {t("attendance.allSent")}
      </span>
    );
  }
  return (
    <span
      className="flex items-center gap-1 rounded-full bg-warning-soft px-3 py-1 text-xs font-semibold text-warning-ink"
      role="status"
    >
      {s.syncing ? (
        <CloudUpload className="h-4 w-4 animate-pulse" aria-hidden />
      ) : (
        <CloudOff className="h-4 w-4" aria-hidden />
      )}
      {t("attendance.notSent", { count: waiting })}
    </span>
  );
}
