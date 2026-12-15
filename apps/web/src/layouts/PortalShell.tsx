// Parent page and student page: a separate, light shell (spec 16, PRT-10).
import { NavLink, Outlet } from "react-router-dom";
import { Home } from "lucide-react";
import { t } from "@/words";
import { useSession } from "@/services/session";
import { Logo } from "@/components/Logo";
import { UserMenu } from "./UserMenu";

export function PortalShell() {
  const { me } = useSession();
  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-surface-line bg-white">
        <div className="mx-auto flex h-16 max-w-3xl items-center justify-between gap-3 px-4">
          <NavLink to="/p" aria-label={t("nav.children")}>
            <Logo />
          </NavLink>
          <UserMenu />
        </div>
      </header>
      <main id="main" className="mx-auto max-w-3xl px-4 py-6">
        <div className="mb-4 flex items-center gap-2 text-sm text-ink-soft">
          <Home className="h-4 w-4" aria-hidden />
          <span>{me?.school?.name}</span>
        </div>
        <Outlet />
      </main>
    </div>
  );
}
