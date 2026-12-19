// Shown on every school page while an EduCore team member reads the school under support access
// (PLAT-04; D71). Says it is read-only and when it ends; "Leave school" goes back to the platform.
import { useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { LifeBuoy } from "lucide-react";
import { t } from "@/words";
import { api } from "@/services/api";
import { useSession } from "@/services/session";
import { Button } from "@/components/ui/button";

export function SupportBanner() {
  const { me } = useSession();
  const qc = useQueryClient();
  const navigate = useNavigate();
  if (!me?.support) return null;
  const until = me.support.expiresAt
    ? new Date(me.support.expiresAt).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })
    : "";
  const leave = async () => {
    await api.post("/platform/support-grants/leave").catch(() => undefined);
    // Leave the school pages first: refreshing while on them would send us to the platform home.
    navigate("/platform/support", { replace: true });
    void qc.invalidateQueries();
  };
  return (
    <div
      role="status"
      className="flex flex-wrap items-center gap-3 bg-warning-soft px-4 py-2 text-sm font-medium text-warning-ink sm:px-6"
    >
      <LifeBuoy className="h-4 w-4" aria-hidden />
      <span className="flex-1">{t("support.banner", { school: me.school?.name ?? "", until })}</span>
      <Button size="sm" variant="secondary" onClick={() => void leave()}>
        {t("support.leave")}
      </Button>
    </div>
  );
}
