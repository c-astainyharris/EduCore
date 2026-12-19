// EduCore team administration: separate from school navigation (6.3, prompt 24).
import { NavLink, Outlet } from "react-router-dom";
import { Building2, LifeBuoy, Package } from "lucide-react";
import { t } from "@/words";
import { Logo } from "@/components/Logo";
import { cn } from "@/components/ui/cn";
import { UserMenu } from "./UserMenu";

export function PlatformShell() {
  const link = ({ isActive }: { isActive: boolean }) =>
    cn(
      "flex items-center gap-2 rounded-lg px-3 py-2 text-sm font-semibold",
      isActive ? "bg-brand text-white" : "text-ink-soft hover:bg-surface-muted",
    );
  return (
    <div className="min-h-screen">
      <header className="border-b border-surface-line bg-white">
        <div className="mx-auto flex h-16 max-w-6xl items-center gap-6 px-4 sm:px-6">
          <Logo />
          <span className="hidden rounded-full bg-warning-soft px-3 py-1 text-xs font-semibold text-warning-ink sm:inline">
            {t("nav.platformTeam")}
          </span>
          <nav className="flex flex-1 gap-1">
            <NavLink to="/platform" end className={link}>
              <Building2 className="h-4 w-4" aria-hidden />
              {t("nav.platformSchools")}
            </NavLink>
            <NavLink to="/platform/plans" className={link}>
              <Package className="h-4 w-4" aria-hidden />
              {t("nav.platformPlans")}
            </NavLink>
            <NavLink to="/platform/support" className={link}>
              <LifeBuoy className="h-4 w-4" aria-hidden />
              {t("nav.platformSupport")}
            </NavLink>
          </nav>
          <UserMenu />
        </div>
      </header>
      <main id="main" className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <Outlet />
      </main>
    </div>
  );
}
