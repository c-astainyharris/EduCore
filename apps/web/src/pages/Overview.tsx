import { useState } from "react";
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
import { Select } from "@/components/ui/form";
import { BarChart, DoughnutChart, LineChart } from "@/components/DashboardCharts";

interface PendingAction {
  id: string;
  title: string;
  count: number;
  priority: "high" | "medium" | "low";
  to: string;
}

function PendingActionsBanner() {
  const q = useQuery({
    queryKey: ["dashboard", "pending-actions"],
    queryFn: () =>
      api.get<{ setup: PendingAction[]; operational: PendingAction[]; total: number; count: number }>(
        "/dashboard/pending-actions",
      ),
  });
  if (q.isLoading || q.error || !q.data || q.data.count === 0) return null;
  const first = [...q.data.operational, ...q.data.setup].sort((a, b) =>
    a.priority === b.priority ? 0 : a.priority === "high" ? -1 : b.priority === "high" ? 1 : 0,
  )[0];
  return (
    <div className="mb-5 rounded-lg border border-warning/40 bg-warning-50 p-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-warning" aria-hidden />
          <div>
            <p className="font-semibold">Pending actions</p>
            <p className="text-sm text-ink-soft">
              {q.data.count} task groups outstanding · {q.data.total} items
              {first ? ` · ${first.title}` : ""}
            </p>
          </div>
        </div>
        {first ? (
          <Link to={first.to} className="inline-flex items-center gap-1 text-sm font-semibold text-action">
            Review <ArrowRight className="h-4 w-4" aria-hidden />
          </Link>
        ) : null}
      </div>
    </div>
  );
}

type Totals = Record<Currency, number>;
const CARD_META: Record<string, { word: WordKey; icon: typeof Users; to?: string }> = {
  students: { word: "card.students", icon: Users, to: "/students" },
  todayAttendance: { word: "card.todayAttendance", icon: CalendarCheck, to: "/attendance" },
  gradesProgress: { word: "card.gradesProgress", icon: BookOpenCheck, to: "/gradesheets" },
  moneyCollected: { word: "card.moneyCollected", icon: Wallet, to: "/fees" },
  waitingApproval: { word: "card.waitingApproval", icon: CheckSquare, to: "/approvals" },
  myClasses: { word: "card.myClasses", icon: CalendarCheck, to: "/attendance" },
  staffOverview: { word: "card.staffOverview", icon: Users, to: "/staff" },
  registrarActivity: { word: "card.registrarActivity", icon: Users, to: "/admissions" },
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
    case "staffOverview": {
      const d = data as { active: number; teachers: number; unassignedTeachers: number };
      return (
        <div className="grid grid-cols-3 gap-3">
          <Stat label="Active staff" value={d.active} />
          <Stat label="Teachers" value={d.teachers} />
          <Stat label="Unassigned" value={d.unassignedTeachers} tone={d.unassignedTeachers ? "warning" : "success"} />
        </div>
      );
    }
    case "registrarActivity": {
      const d = data as { active: number; newAdmissions: number; pending: number; transferred: number; incomplete: number };
      return (
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          <Stat label="Active students" value={d.active} />
          <Stat label="New admissions" value={d.newAdmissions} tone="success" />
          <Stat label="Pending" value={d.pending} tone={d.pending ? "warning" : "default"} />
          <Stat label="Transferred" value={d.transferred} />
          <Stat label="Incomplete records" value={d.incomplete} tone={d.incomplete ? "warning" : "default"} />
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
  const [days, setDays] = useState(90);
  const [yearId, setYearId] = useState("");
  const [levelId, setLevelId] = useState("");
  const [termId, setTermId] = useState("");
  const [classId, setClassId] = useState("");
  const [sectionId, setSectionId] = useState("");
  const [subjectId, setSubjectId] = useState("");
  const chartQuery = useQuery({
    queryKey: ["dashboard-charts", days, yearId, levelId, termId, classId, sectionId, subjectId],
    queryFn: () => {
      const params = new URLSearchParams({ days: String(days) });
      if (yearId) params.set("yearId", yearId);
      if (levelId) params.set("levelId", levelId);
      if (termId) params.set("termId", termId);
      if (classId) params.set("classId", classId);
      if (sectionId) params.set("sectionId", sectionId);
      if (subjectId) params.set("subjectId", subjectId);
      return api.get<{
        academicYear: { id: string; name: string } | null;
        enrollmentTrend: { date: string; count: number }[] | null;
        enrollmentByLevel: { label: string; stage: string; count: number }[] | null;
        attendanceTrend: { date: string; present: number; absent: number; late: number; excused: number }[] | null;
        academicPerformance: { label: string; average: number; count: number }[] | null;
        finance: {
          currencies: { currency: string; billedMinor: number; collectedMinor: number; owedMinor: number }[];
          monthly: { month: string; LRD: number; USD: number }[];
          paymentStatus: { status: string; count: number }[];
        } | null;
        feeCollectionTrend: { month: string; LRD: number; USD: number }[] | null;
        staffDistribution: { label: string; count: number }[] | null;
        gradesheetProgress: { status: string; count: number }[] | null;
        admissionsTrend: { month: string; count: number }[] | null;
        registrationStatus: { status: string; count: number }[] | null;
        transfers: { month: string; count: number }[] | null;
      }>(`/dashboard/charts?${params.toString()}`);
    },
  });
  const years = useQuery({
    queryKey: ["academic-years-filter"],
    queryFn: () =>
      api.get<{ data: { id: string; name: string; semesters: { id: string; name: string }[] }[] }>(
        "/academic-years",
      ),
  });
  const levels = useQuery({
    queryKey: ["levels-filter"],
    queryFn: () =>
      api.get<{
        data: {
          id: string;
          name: string;
          classes: { id: string; name: string; sections: { id: string; name: string }[] }[];
        }[];
      }>("/levels"),
  });
  const subjects = useQuery({
    queryKey: ["subjects-filter"],
    queryFn: () => api.get<{ data: { id: string; name: string }[] }>("/subjects"),
  });
  const selectedYear = years.data?.data.find((year) => year.id === yearId);
  const selectedLevel = levels.data?.data.find((level) => level.id === levelId);
  const classes = selectedLevel?.classes ?? [];
  const selectedClass = classes.find((klass) => klass.id === classId);
  return (
    <>
      <PageHeader title={t("overview.greeting", { name: first })} help={t("help.overview")} />
      <PendingActionsBanner />
      <Card className="mb-5">
        <CardBody>
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="grid gap-1 text-xs font-semibold text-ink-soft">
              Date range
              <Select value={String(days)} onChange={(e) => setDays(Number(e.target.value))} className="h-9 w-36">
                <option value="30">Last 30 days</option>
                <option value="90">Last 90 days</option>
                <option value="180">Last 180 days</option>
                <option value="365">Last 365 days</option>
              </Select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-ink-soft">
              Academic year
              <Select
                value={yearId}
                onChange={(e) => {
                  setYearId(e.target.value);
                  setTermId("");
                }}
                className="h-9 w-48"
              >
                <option value="">Current year</option>
                {years.data?.data.map((year) => (
                  <option key={year.id} value={year.id}>{year.name}</option>
                ))}
              </Select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-ink-soft">
              Academic level
              <Select
                value={levelId}
                onChange={(e) => {
                  setLevelId(e.target.value);
                  setClassId("");
                  setSectionId("");
                }}
                className="h-9 w-44"
              >
                <option value="">All levels</option>
                {levels.data?.data.map((level) => (
                  <option key={level.id} value={level.id}>{level.name}</option>
                ))}
              </Select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-ink-soft">
              Term
              <Select value={termId} onChange={(e) => setTermId(e.target.value)} className="h-9 w-40">
                <option value="">All terms</option>
                {(yearId ? selectedYear?.semesters : years.data?.data.flatMap((year) => year.semesters))?.map((term) => (
                  <option key={term.id} value={term.id}>{term.name}</option>
                ))}
              </Select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-ink-soft">
              Class
              <Select
                value={classId}
                onChange={(e) => {
                  setClassId(e.target.value);
                  setSectionId("");
                }}
                className="h-9 w-40"
              >
                <option value="">All classes</option>
                {classes.map((klass) => (
                  <option key={klass.id} value={klass.id}>{klass.name}</option>
                ))}
              </Select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-ink-soft">
              Section
              <Select value={sectionId} onChange={(e) => setSectionId(e.target.value)} className="h-9 w-36">
                <option value="">All sections</option>
                {selectedClass?.sections.map((section) => (
                  <option key={section.id} value={section.id}>{section.name}</option>
                ))}
              </Select>
            </label>
            <label className="grid gap-1 text-xs font-semibold text-ink-soft">
              Subject
              <Select value={subjectId} onChange={(e) => setSubjectId(e.target.value)} className="h-9 w-40">
                <option value="">All subjects</option>
                {subjects.data?.data.map((subject) => (
                  <option key={subject.id} value={subject.id}>{subject.name}</option>
                ))}
              </Select>
            </label>
          </div>
          {chartQuery.isLoading ? (
            <Skeleton className="h-64" />
          ) : chartQuery.error ? (
            <ErrorState error={chartQuery.error} onRetry={() => void chartQuery.refetch()} />
          ) : chartQuery.data ? (
            <div className="grid gap-5 xl:grid-cols-2">
              {chartQuery.data.enrollmentTrend ? (
                <Card>
                  <CardBody>
                    <LineChart
                      title="Student enrollment trend"
                      labels={chartQuery.data.enrollmentTrend.map((d) => d.date.slice(0, 7))}
                      series={[{ label: "Active students", values: chartQuery.data.enrollmentTrend.map((d) => d.count), color: "#2563eb" }]}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.enrollmentByLevel ? (
                <Card>
                  <CardBody>
                    <DoughnutChart
                      title="Student distribution by level"
                      data={chartQuery.data.enrollmentByLevel.map((d) => ({ label: d.label, value: d.count }))}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.attendanceTrend ? (
                <Card>
                  <CardBody>
                    <LineChart
                      title="Attendance trend"
                      labels={chartQuery.data.attendanceTrend.map((d) => d.date.slice(5))}
                      series={[
                        { label: "Present", values: chartQuery.data.attendanceTrend.map((d) => d.present), color: "#16a34a" },
                        { label: "Absent", values: chartQuery.data.attendanceTrend.map((d) => d.absent), color: "#dc2626" },
                        { label: "Late", values: chartQuery.data.attendanceTrend.map((d) => d.late), color: "#f59e0b" },
                      ]}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.academicPerformance ? (
                <Card>
                  <CardBody>
                    <BarChart
                      title="Academic performance by subject"
                      valueSuffix="%"
                      data={chartQuery.data.academicPerformance.map((d) => ({ label: d.label, value: d.average }))}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.finance ? (
                <Card>
                  <CardBody>
                    <BarChart
                      title="Financial overview"
                      data={chartQuery.data.finance.currencies.flatMap((c) => [
                        { label: `${c.currency} billed`, value: c.billedMinor / 100 },
                        { label: `${c.currency} collected`, value: c.collectedMinor / 100 },
                        { label: `${c.currency} owed`, value: c.owedMinor / 100 },
                      ])}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.feeCollectionTrend ? (
                <Card>
                  <CardBody>
                    <LineChart
                      title="Fee collection trends"
                      labels={chartQuery.data.feeCollectionTrend.map((d) => d.month)}
                      series={[
                        { label: "LRD", values: chartQuery.data.feeCollectionTrend.map((d) => d.LRD / 100), color: "#2563eb" },
                        { label: "USD", values: chartQuery.data.feeCollectionTrend.map((d) => d.USD / 100), color: "#16a34a" },
                      ]}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.staffDistribution ? (
                <Card>
                  <CardBody>
                    <DoughnutChart
                      title="Staff distribution"
                      data={chartQuery.data.staffDistribution.map((d) => ({ label: d.label, value: d.count }))}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.gradesheetProgress ? (
                <Card>
                  <CardBody>
                    <BarChart
                      title="Gradesheet progress"
                      data={chartQuery.data.gradesheetProgress.map((d) => ({ label: d.status, value: d.count }))}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.admissionsTrend ? (
                <Card>
                  <CardBody>
                    <LineChart
                      title="New admissions over time"
                      labels={chartQuery.data.admissionsTrend.map((d) => d.month)}
                      series={[{ label: "Admissions", values: chartQuery.data.admissionsTrend.map((d) => d.count), color: "#7c3aed" }]}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.registrationStatus ? (
                <Card>
                  <CardBody>
                    <DoughnutChart
                      title="Registration status"
                      data={chartQuery.data.registrationStatus.map((d) => ({ label: d.status, value: d.count }))}
                    />
                  </CardBody>
                </Card>
              ) : null}
              {chartQuery.data.transfers ? (
                <Card>
                  <CardBody>
                    <BarChart
                      title="Student transfers"
                      data={chartQuery.data.transfers.map((d) => ({ label: d.month, value: d.count }))}
                    />
                  </CardBody>
                </Card>
              ) : null}
            </div>
          ) : null}
        </CardBody>
      </Card>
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
