import { useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import * as D from "@radix-ui/react-dialog";
import { useQuery } from "@tanstack/react-query";
import { CalendarRange, Menu, PanelLeftClose, PanelLeftOpen, WifiOff, X } from "lucide-react";
import { t } from "@/words";
import { api } from "@/services/api";
import { useSession } from "@/services/session";
import { activeNav, filterNav, SCHOOL_NAV, type NavGroup } from "@/app/navigation";
import { Logo } from "@/components/Logo";
import { GlobalSearch } from "@/components/GlobalSearch";
import { cn } from "@/components/ui/cn";
import { useOnline } from "@/hooks/useOnline";
import { UserMenu } from "./UserMenu";
import { SupportBanner } from "@/components/SupportBanner";
import { SyncIndicator } from "@/offline/SyncIndicator";
import { NoticesBell } from "@/components/NoticesBell";

const COLLAPSED_KEY = "educore.navCollapsed";

function initials(name: string) {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

/** The school's own logo on its address (D72); initials when there is none or off-school. */
function SchoolMark({ name, className }: { name: string; className?: string }) {
  const [failed, setFailed] = useState(false);
  if (!name) return null;
  if (failed)
    return (
      <span
        className={cn(
          "flex items-center justify-center rounded-lg bg-brand text-sm font-bold text-white",
          className,
        )}
      >
        {initials(name)}
      </span>
    );
  return (
    <img
      src="/api/v1/site/logo"
      alt=""
      onError={() => setFailed(true)}
      className={cn("rounded-lg bg-white object-contain", className)}
    />
  );
}

function NavList({
  groups,
  onNavigate,
  collapsed = false,
  activeTo,
}: {
  groups: NavGroup[];
  onNavigate?: () => void;
  collapsed?: boolean;
  /** The one item the current path belongs to (longest match); others stay plain. */
  activeTo?: string;
}) {
  return (
    <nav aria-label={t("nav.openMenu")} className="space-y-6">
      {groups.map((g) => (
        <div key={g.word}>
          {collapsed ? (
            <div className="mx-2 mb-2 border-t border-white/10" aria-hidden />
          ) : (
            <div className="px-3 pb-2 text-xs font-semibold uppercase tracking-wide text-white/50">
              {t(g.word)}
            </div>
          )}
          <ul className="space-y-0.5">
            {g.items.map((i) => {
              const isActive = i.to === activeTo;
              return (
                <li key={i.to}>
                  <NavLink
                    to={i.to}
                    onClick={onNavigate}
                    title={collapsed ? t(i.word) : undefined}
                    aria-label={collapsed ? t(i.word) : undefined}
                    aria-current={isActive ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-3 rounded-lg px-3 py-2.5 text-[15px] font-medium transition-colors",
                      collapsed && "justify-center px-0",
                      isActive
                        ? "bg-white/12 bg-white/10 text-white"
                        : "text-white/75 hover:bg-white/5 hover:text-white",
                    )}
                  >
                    <i.icon className="h-5 w-5 shrink-0" aria-hidden />
                    {collapsed ? null : t(i.word)}
                  </NavLink>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

export function AppShell() {
  const { me, can, canWholeSchool, feature } = useSession();
  const [open, setOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(
    () => localStorage.getItem(COLLAPSED_KEY) === "1",
  );
  const toggleCollapsed = () => {
    setCollapsed((c) => {
      localStorage.setItem(COLLAPSED_KEY, c ? "0" : "1");
      return !c;
    });
  };
  const online = useOnline();
  const location = useLocation();
  const groups = filterNav(SCHOOL_NAV, can, feature, canWholeSchool);
  const active = activeNav(groups, location.pathname);
  // The school year every staff screen works in (SCH-02); hidden when none is current.
  const years = useQuery({
    queryKey: ["academic-years"],
    queryFn: () => api.get<{ data: { name: string; status: string }[] }>("/academic-years"),
    enabled: !!me?.school,
    staleTime: 300_000,
  });
  const currentYear = years.data?.data.find((y) => y.status === "current")?.name;
  const schoolName = me?.school?.name ?? "";
  return (
    <div className={cn("min-h-screen", collapsed ? "lg:pl-20" : "lg:pl-72")}>
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-white focus:px-3 focus:py-2"
      >
        {t("app.skipToContent")}
      </a>
      <aside
        className={cn(
          "fixed inset-y-0 left-0 hidden flex-col overflow-y-auto bg-brand px-4 py-5 transition-[width] lg:flex",
          collapsed ? "w-20" : "w-72",
        )}
      >
        <div className={cn("mb-5 flex items-center border-b border-white/10 pb-5", collapsed ? "justify-center" : "justify-between px-2")}>
          {collapsed ? (
            <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/10 text-lg font-bold text-white">
              {initials(schoolName)}
            </span>
          ) : (
            <Logo light />
          )}
          {!collapsed ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              title={t("app.collapseMenu")}
              aria-label={t("app.collapseMenu")}
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white/70 hover:bg-white/10 hover:text-white"
            >
              <PanelLeftClose className="h-5 w-5" aria-hidden />
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleCollapsed}
              title={t("app.expandMenu")}
              aria-label={t("app.expandMenu")}
              className="absolute left-1/2 top-16 flex h-9 w-9 -translate-x-1/2 items-center justify-center rounded-lg border border-white/10 bg-brand-700 text-white shadow-sm hover:bg-white/10"
            >
              <PanelLeftOpen className="h-5 w-5" aria-hidden />
            </button>
          )}
        </div>
        <NavList groups={groups} collapsed={collapsed} activeTo={active?.item.to} />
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
            <NavList groups={groups} onNavigate={() => setOpen(false)} activeTo={active?.item.to} />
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
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <SchoolMark name={schoolName} className="h-9 w-9 shrink-0" />
            <div className="min-w-0">
              <div className="truncate text-base font-semibold leading-tight">{schoolName}</div>
              <div className="hidden items-center gap-1.5 text-xs text-ink-soft md:flex">
                {active ? (
                  <span className="truncate">
                    {t(active.group.word)} · {t(active.item.word)}
                  </span>
                ) : null}
                {currentYear ? (
                  <span className="inline-flex items-center gap-1 rounded-full bg-surface-muted px-2 py-0.5 font-medium">
                    <CalendarRange className="h-3 w-3" aria-hidden />
                    {currentYear}
                  </span>
                ) : null}
              </div>
            </div>
          </div>
          <GlobalSearch />
          <SyncIndicator />
          <NoticesBell />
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
