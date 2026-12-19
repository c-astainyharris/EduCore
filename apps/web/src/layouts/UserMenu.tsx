import * as M from "@radix-ui/react-dropdown-menu";
import { ChevronDown, KeyRound, LogOut, MonitorSmartphone, Repeat } from "lucide-react";
import { useLocation, useNavigate } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { api } from "@/services/api";
import { t } from "@/words";
import { schoolUrl } from "@/hooks/useSite";
import { useSession } from "@/services/session";
import { useSignOutGuard } from "@/offline/useSignOutGuard";

export function UserMenu() {
  const { me } = useSession();
  const navigate = useNavigate();
  const { pathname } = useLocation();
  // Each shell has its own account page: staff /account, portal /p/account, platform /platform/account.
  const accountPath = pathname.startsWith("/platform")
    ? "/platform/account"
    : pathname === "/p" || pathname.startsWith("/p/")
      ? "/p/account"
      : "/account";
  const { requestSignOut, guard } = useSignOutGuard();
  const qc = useQueryClient();
  // PRT-08: end every session of this parent or student, on every phone and computer.
  const signOutEverywhere = async () => {
    await api.post("/portal/sign-out-everywhere").catch(() => undefined);
    qc.clear();
    navigate("/sign-in", { replace: true });
  };
  if (!me) return null;
  const initials = me.user.fullName
    .split(" ")
    .map((p) => p[0])
    .slice(0, 2)
    .join("");
  return (
    <>
      <M.Root>
        <M.Trigger
          className="flex items-center gap-2 rounded-lg px-2 py-1.5 hover:bg-surface-muted"
          aria-label={t("nav.myProfile")}
        >
          <span className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-sm font-semibold text-white">
            {initials}
          </span>
          <span className="hidden text-left text-sm leading-tight sm:block">
            <span className="block font-semibold">{me.user.fullName}</span>
            <span className="block text-ink-soft">{me.roles.map((r) => roleWord(r)).join(", ")}</span>
          </span>
          <ChevronDown className="h-4 w-4 text-ink-soft" aria-hidden />
        </M.Trigger>
        <M.Portal>
          <M.Content
            align="end"
            sideOffset={6}
            className="z-50 min-w-[220px] rounded-lg border border-surface-line bg-white p-1 shadow-pop"
          >
            {me.site?.kind === "school"
              ? // On a school's own address (D72) the school cannot be switched: link to the others.
                me.schools
                  .filter((s) => s.id !== me.school?.id && s.address)
                  .map((s) => (
                    <M.Item
                      key={s.id}
                      onSelect={() => window.location.assign(schoolUrl(s.address!))}
                      className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface-muted"
                    >
                      <Repeat className="h-4 w-4" aria-hidden />
                      {t("site.otherSchool", { school: s.name })}
                    </M.Item>
                  ))
              : null}
            {me.site?.kind !== "school" && me.schools.length > 1 ? (
              <M.Item
                onSelect={() => navigate("/choose-school")}
                className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface-muted"
              >
                <Repeat className="h-4 w-4" aria-hidden />
                {t("nav.switchSchool")}
              </M.Item>
            ) : null}
            <M.Item
              onSelect={() => navigate(accountPath)}
              className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface-muted"
            >
              <KeyRound className="h-4 w-4" aria-hidden />
              {t("account.changePassword")}
            </M.Item>
            {me.portalRole ? (
              <M.Item
                onSelect={() => void signOutEverywhere()}
                className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm outline-none data-[highlighted]:bg-surface-muted"
              >
                <MonitorSmartphone className="h-4 w-4" aria-hidden />
                {t("auth.signOutEverywhere")}
              </M.Item>
            ) : null}
            <M.Item
              onSelect={requestSignOut}
              className="flex cursor-pointer items-center gap-2 rounded-md px-3 py-2 text-sm text-danger outline-none data-[highlighted]:bg-danger-soft"
            >
              <LogOut className="h-4 w-4" aria-hidden />
              {t("auth.signOut")}
            </M.Item>
          </M.Content>
        </M.Portal>
      </M.Root>
      {guard}
    </>
  );
}

const ROLE_WORD: Record<string, Parameters<typeof t>[0]> = {
  owner: "role.owner",
  principal: "role.principal",
  vice_principal: "role.vicePrincipal",
  registrar: "role.registrar",
  finance_officer: "role.financeOfficer",
  teacher: "role.teacher",
  parent: "role.parent",
  student: "role.student",
};
export const roleWord = (code: string) => (ROLE_WORD[code] ? t(ROLE_WORD[code]!) : code);
