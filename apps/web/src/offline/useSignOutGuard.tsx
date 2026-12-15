// Sign-out with unsent rolls needs an explicit "throw away" (spec 16.3, A2).
import { useState } from "react";
import { t } from "@/words";
import { useSession } from "@/services/session";
import { ConfirmDialog } from "@/components/ui/dialog";
import { clearUser, outbox } from "./db";

export function useSignOutGuard() {
  const { me, signOut } = useSession();
  const [count, setCount] = useState(0);
  const [open, setOpen] = useState(false);
  const finish = async () => {
    if (me) await clearUser(me.user.id).catch(() => undefined);
    await signOut();
  };
  const requestSignOut = async () => {
    const n = me ? (await outbox(me.user.id).catch(() => [])).length : 0;
    if (n > 0) {
      setCount(n);
      setOpen(true);
    } else await finish();
  };
  const guard = (
    <ConfirmDialog
      open={open}
      onOpenChange={setOpen}
      message={t("attendance.notSent", { count })}
      confirmLabel={t("action.throwAway")}
      tone="danger"
      onConfirm={() => void finish()}
    />
  );
  return { requestSignOut: () => void requestSignOut(), guard };
}
