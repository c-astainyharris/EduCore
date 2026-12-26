// The notices bell (top bar): the person's own notices, newest first. Polls every
// minute and on window focus; opening marks nothing — each notice is marked when opened.
import * as M from "@radix-ui/react-dropdown-menu";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Bell } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { api } from "@/services/api";
import { t } from "@/words";
import { useSession } from "@/services/session";
import { cn } from "@/components/ui/cn";

interface Notice {
  id: string;
  kind: string;
  title: string;
  body: string | null;
  link: string | null;
  read: boolean;
  at: string;
}

interface NoticesData {
  unread: number;
  data: Notice[];
}

export function NoticesBell() {
  const { can } = useSession();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const enabled = can("dashboard.read");
  const q = useQuery({
    queryKey: ["notices"],
    queryFn: () => api.get<NoticesData>("/notices?limit=20"),
    enabled,
    refetchInterval: 60_000,
    refetchOnWindowFocus: true,
  });
  if (!enabled) return null;
  const unread = q.data?.unread ?? 0;

  const refresh = () => void qc.invalidateQueries({ queryKey: ["notices"] });
  const open = async (n: Notice) => {
    if (!n.read) await api.post(`/notices/${n.id}/read`).catch(() => undefined);
    refresh();
    if (n.link) navigate(n.link);
  };
  const markAll = async () => {
    await api.post("/notices/read-all").catch(() => undefined);
    refresh();
  };

  return (
    <M.Root>
      <M.Trigger
        className="relative rounded-md p-2 text-ink-soft hover:bg-surface-muted"
        aria-label={t("nav.notifications")}
      >
        <Bell className="h-5 w-5" aria-hidden />
        {unread > 0 ? (
          <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-danger px-1 text-[10px] font-bold text-white">
            {unread > 9 ? "9+" : unread}
          </span>
        ) : null}
      </M.Trigger>
      <M.Portal>
        <M.Content
          align="end"
          sideOffset={6}
          className="z-50 w-[min(24rem,calc(100vw-2rem))] rounded-lg border border-surface-line bg-white shadow-pop"
        >
          <div className="flex items-center justify-between border-b border-surface-line px-4 py-2.5">
            <span className="text-sm font-semibold">{t("nav.notifications")}</span>
            {unread > 0 ? (
              <button
                type="button"
                onClick={() => void markAll()}
                className="text-xs font-medium text-action hover:underline"
              >
                {t("nav.markAllRead")}
              </button>
            ) : null}
          </div>
          <div className="max-h-96 overflow-y-auto">
            {(q.data?.data ?? []).length === 0 ? (
              <p className="px-4 py-6 text-center text-sm text-ink-soft">{t("nav.noNotifications")}</p>
            ) : (
              <ul>
                {q.data!.data.map((n) => (
                  <li key={n.id}>
                    <button
                      type="button"
                      onClick={() => void open(n)}
                      className={cn(
                        "flex w-full flex-col gap-0.5 px-4 py-3 text-left hover:bg-surface-muted",
                        !n.read && "bg-action/5",
                      )}
                    >
                      <span className="flex items-baseline justify-between gap-2">
                        <span className={cn("text-sm", !n.read ? "font-semibold" : "font-medium")}>
                          {n.title}
                        </span>
                        <span className="shrink-0 text-[11px] text-ink-soft">
                          {new Date(n.at).toLocaleString()}
                        </span>
                      </span>
                      {n.body ? <span className="text-xs text-ink-soft">{n.body}</span> : null}
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </M.Content>
      </M.Portal>
    </M.Root>
  );
}
