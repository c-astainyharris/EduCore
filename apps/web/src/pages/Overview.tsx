import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import {
  AlertCircle,
  ArrowRight,
  BookOpenCheck,
  CalendarCheck,
  CheckSquare,
  Users,
  Wallet,
} from "lucide-react";
import type { Currency } from "@educore/shared";
import { t, type WordKey } from "@/words";
import { api } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Card, CardBody, CardHeader, Stat } from "@/components/ui/card";
import { ErrorState, Skeleton } from "@/components/ui/feedback";
import { Money } from "@/components/ui/money";
import { StatusBadge } from "@/components/ui/badge";

type Totals = Record<Currency, number>;
const CARD_META: Record<string, { word: WordKey; icon: typeof Users; to?: string }> = {
  students: { word: "card.students", icon: Users, to: "/students" },
  todayAttendance: { word: "card.todayAttendance", icon: CalendarCheck, to: "/attendance" },
  gradesProgress: { word: "card.gradesProgress", icon: BookOpenCheck, to: "/gradesheets" },
  moneyCollected: { word: "card.moneyCollected", icon: Wallet, to: "/fees" },
  waitingApproval: { word: "card.waitingApproval", icon: CheckSquare, to: "/approvals" },
  myClasses: { word: "card.myClasses", icon: CalendarCheck, to: "/attendance" },
};

function CardContent({ card, data }: { card: string; data: Record<string, unknown> }) {
  switch (card) {
    case "students": {
      const d = data as { total: number; byLevel: { level: string; count: number }[] };
      return (
        <div className="space-y-3">
          <Stat label={t("overview.activeStudents")} value={d.total} />
          <ul className="space-y-1 text-sm">
            {d.byLevel.map((l) => (
              <li key={l.level} className="flex justify-between">
                <span className="text-ink-soft">{l.level}</span>
                <span className="font-semibold tabular-nums">{l.count}</span>
              </li>
            ))}
          </ul>
        </div>
      );
    }
    case "todayAttendance": {
      const d = data as { counts: Record<string, number>; sectionsWithoutRoll: number };
      const total = Object.values(d.counts).reduce((s, n) => s + n, 0);
      const rate = total
        ? Math.round((((d.counts.present ?? 0) + (d.counts.late ?? 0)) / total) * 100)
        : null;
      return (
        <div className="grid grid-cols-2 gap-4">
          <Stat label={t("overview.presentRate")} value={rate === null ? "—" : `${rate}%`} tone="success" />
          <Stat
            label={t("overview.noRollYet")}
            value={d.sectionsWithoutRoll}
            tone={d.sectionsWithoutRoll ? "warning" : "default"}
          />
        </div>
      );
    }
    case "gradesProgress": {
      const d = data as Record<string, number>;
      return (
        <ul className="space-y-2">
          {["draft", "submitted", "returned", "released"].map((s) => (
            <li key={s} className="flex items-center justify-between">
              <StatusBadge status={s} />
              <span className="font-semibold tabular-nums">{d[s] ?? 0}</span>
            </li>
          ))}
        </ul>
      );
    }
    case "moneyCollected": {
      const d = data as { collectedToday: Totals; waitingToCheck: Totals; owed: Totals };
      return (
        <div className="space-y-3">
          <div className="text-sm text-ink-soft">{t("money.collectedToday")}</div>
          <div className="flex flex-wrap gap-x-6 gap-y-1 text-xl font-bold">
            <Money amountMinor={d.collectedToday.USD} currency="USD" />
            <Money amountMinor={d.collectedToday.LRD} currency="LRD" />
          </div>
          <div className="grid grid-cols-2 gap-3 border-t border-surface-line pt-3 text-sm">
            <div>
              <div className="text-ink-soft">{t("money.owed")}</div>
              <Money amountMinor={d.owed.USD} currency="USD" className="block font-semibold" />
              <Money amountMinor={d.owed.LRD} currency="LRD" className="block font-semibold" />
            </div>
            <div>
              <div className="text-ink-soft">{t("money.waitingToCheck")}</div>
              <Money amountMinor={d.waitingToCheck.USD} currency="USD" className="block font-semibold" />
              <Money amountMinor={d.waitingToCheck.LRD} currency="LRD" className="block font-semibold" />
            </div>
          </div>
          <p className="text-xs text-ink-faint">{t("money.keptApart")}</p>
        </div>
      );
    }
    case "waitingApproval": {
      const d = data as { paymentCancellations: number; gradesheets: number };
      return (
        <div className="grid grid-cols-2 gap-4">
          <Stat
            label={t("overview.gradesheetsWaiting")}
            value={d.gradesheets}
            tone={d.gradesheets ? "warning" : "default"}
          />
          <Stat
            label={t("overview.cancellationsWaiting")}
            value={d.paymentCancellations}
            tone={d.paymentCancellations ? "warning" : "default"}
          />
        </div>
      );
    }
    case "myClasses": {
      const d = data as { rollsToTake: number; gradesheetsSentBack: number; gradesheetsDraft: number };
      return (
        <div className="grid grid-cols-3 gap-3">
          <Stat
            label={t("overview.rollsToTake")}
            value={d.rollsToTake}
            tone={d.rollsToTake ? "warning" : "success"}
          />
          <Stat
            label={t("status.returned")}
            value={d.gradesheetsSentBack}
            tone={d.gradesheetsSentBack ? "danger" : "default"}
          />
          <Stat label={t("status.draft")} value={d.gradesheetsDraft} />
        </div>
      );
    }
    default:
      return null;
  }
}

function DashboardCard({ card }: { card: string }) {
  const meta = CARD_META[card];
  const q = useQuery({
    queryKey: ["dashboard", card],
    queryFn: () => api.get<Record<string, unknown>>(`/dashboard/${card}`),
  });
  if (!meta) return null;
  const Icon = meta.icon;
  return (
    <Card className="flex flex-col">
      <CardHeader title={t(meta.word)} icon={<Icon className="h-5 w-5" aria-hidden />} />
      <CardBody className="flex-1">
        {q.isLoading ? (
          <div className="space-y-2">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-4 w-full" />
            <Skeleton className="h-4 w-2/3" />
          </div>
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : (
          <CardContent card={card} data={q.data!} />
        )}
      </CardBody>
      {meta.to ? (
        <Link
          to={meta.to}
          className="flex items-center justify-end gap-1 border-t border-surface-line px-5 py-3 text-sm font-semibold text-action hover:bg-surface-muted/60"
        >
          {t("action.viewAll")} <ArrowRight className="h-4 w-4" aria-hidden />
        </Link>
      ) : null}
    </Card>
  );
}

export function OverviewPage() {
  const { me } = useSession();
  const q = useQuery({ queryKey: ["dashboard"], queryFn: () => api.get<{ cards: string[] }>("/dashboard") });
  const first = me?.user.fullName.split(" ")[0] ?? "";
  return (
    <>
      <PageHeader title={t("overview.greeting", { name: first })} help={t("help.overview")} />
      {q.error ? <ErrorState error={q.error} onRetry={() => void q.refetch()} /> : null}
      {q.data && q.data.cards.length === 0 ? (
        <Card>
          <CardBody className="flex items-center gap-3 text-ink-soft">
            <AlertCircle className="h-5 w-5" aria-hidden />
            {t("overview.nothingYet")}
          </CardBody>
        </Card>
      ) : null}
      <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
        {q.isLoading
          ? [1, 2, 3].map((i) => <Skeleton key={i} className="h-56" />)
          : q.data?.cards.map((c) => <DashboardCard key={c} card={c} />)}
      </div>
    </>
  );
}
