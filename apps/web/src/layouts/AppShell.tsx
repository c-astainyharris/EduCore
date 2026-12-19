import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import * as D from "@radix-ui/react-dialog";
import { Bell, Menu, WifiOff, X } from "lucide-react";
import { t } from "@/words";
import { useSession } from "@/services/session";
import { filterNav, SCHOOL_NAV, type NavGroup } from "@/app/navigation";
import { Logo } from "@/components/Logo";
import { cn } from "@/components/ui/cn";
import { useOnline } from "@/hooks/useOnline";
import { UserMenu } from "./UserMenu";
import { SupportBanner } from "@/components/SupportBanner";
import { SyncIndicator } from "@/offline/SyncIndicator";

function NavList({ groups, onNavigate }: { groups: NavGroup[]; onNavigate?: () => void }) {
  return (
    <nav aria-label={t("nav.openMenu")} className="space-y-6">
      {groups.map((g) => (
        <div key={g.word}>
          <div className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-white/50">
            {t(g.word)}
          </div>
          <ul className="space-y-0.5">
            {g.items.map((i) => (
              <li key={i.to}>
                <NavLink
                  to={i.to}
                  end={i.to === "/" || i.to === "/students"}
                  onClick={onNavigate}
                  className={({ isActive }) =>
                    cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium transition-colors",
                      isActive
                        ? "bg-white/12 bg-white/10 text-white"
                        : "text-white/75 hover:bg-white/5 hover:text-white",
                    )
                  }
                >
                  <i.icon className="h-5 w-5 shrink-0" aria-hidden />
                  {t(i.word)}
                </NavLink>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function AppShell() {
  const { me, can, canWholeSchool, feature } = useSession();
  const [open, setOpen] = useState(false);
  const online = useOnline();
  const location = useLocation();
  const groups = filterNav(SCHOOL_NAV, can, feature, canWholeSchool);
  return (
    <div className="min-h-screen lg:pl-72">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2"
      >
        {t("app.skipToContent")}
      </a>
      <aside className="fixed inset-y-0 left-0 hidden w-72 flex-col overflow-y-auto bg-brand px-4 py-5 lg:flex">
        <div className="px-2 pb-6">
          <Logo light />
        </div>
        <NavList groups={groups} />
      </aside>
      <D.Root open={open} onOpenChange={setOpen}>
        <D.Portal>
          <D.Overlay className="fixed inset-0 z-40 bg-ink/50 lg:hidden" />
          <D.Content className="fixed inset-y-0 left-0 z-50 w-[85vw] max-w-xs overflow-y-auto bg-brand px-4 py-5 lg:hidden">
            <D.Title className="sr-only">{t("nav.openMenu")}</D.Title>
            <D.Description className="sr-only">{me?.school?.name}</D.Description>
            <div className="flex items-center justify-between px-2 pb-6">
              <Logo light />
              <D.Close
                className="rounded-md p-2 text-white hover:bg-white/10"
                aria-label={t("nav.closeMenu")}
              >
                <X className="h-6 w-6" aria-hidden />
              </D.Close>
            </div>
            <NavList groups={groups} onNavigate={() => setOpen(false)} />
          </D.Content>
        </D.Portal>
      </D.Root>
      <header className="sticky top-0 z-30 border-b border-surface-line bg-white/95 backdrop-blur">
        <div className="flex h-16 items-center gap-3 px-4 sm:px-6">
          <button
            className="rounded-md p-2 hover:bg-surface-muted lg:hidden"
            onClick={() => setOpen(true)}
            aria-label={t("nav.openMenu")}
          >
            <Menu className="h-6 w-6" aria-hidden />
          </button>
          <div className="min-w-0 flex-1">
            <div className="truncate text-base font-semibold">{me?.school?.name}</div>
          </div>
          <SyncIndicator />
          <button
            className="relative rounded-md p-2 text-ink-soft hover:bg-surface-muted"
            aria-label={t("nav.notifications")}
            title={t("nav.noNotifications")}
          >
            <Bell className="h-5 w-5" aria-hidden />
          </button>
          <UserMenu />
        </div>
        <SupportBanner />
        {!online ? (
          <div className="flex items-center gap-2 bg-warning-soft px-4 py-2 text-sm font-medium text-warning-ink sm:px-6">
            <WifiOff className="h-4 w-4" aria-hidden /> {t("app.offlineBanner")}
          </div>
        ) : null}
      </header>
      <main id="main" key={location.pathname} className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-8">
        <Outlet />
      </main>
    </div>
  );
}
