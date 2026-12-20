// Take the roll, online or offline (spec 10.2, 16.3). Rolls are saved on the phone first,
// then sent; the server answer decides what the teacher sees.
import { useEffect, useMemo, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, CloudOff, RefreshCw, Send } from "lucide-react";
import type { AttendanceStatus } from "@educore/shared";
import { t, type WordKey } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { useOnline } from "@/hooks/useOnline";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { cn } from "@/components/ui/cn";
import { getRosters, outbox, saveRosters, type OutboxItem, type RosterCache } from "@/offline/db";
import { keepMine, keepSaved, onSyncStatus, queueRoll, startSync, syncOnce } from "@/offline/sync";

const STATUSES: { code: AttendanceStatus; word: WordKey; short: string; on: string }[] = [
  { code: "present", word: "status.present", short: "P", on: "bg-success text-white border-success" },
  { code: "absent", word: "status.absent", short: "A", on: "bg-danger text-white border-danger" },
  { code: "late", word: "status.late", short: "L", on: "bg-warning text-white border-warning" },
  { code: "excused", word: "status.excused", short: "E", on: "bg-action text-white border-action" },
];

const todayIso = () => new Date().toISOString().slice(0, 10);
type Mark = { status: AttendanceStatus | null; reason: string };

export function AttendancePage() {
  const { me } = useSession();
  const userId = me!.user.id;
  const online = useOnline();
  const toast = useToast();
  const qc = useQueryClient();
  const [sectionId, setSectionId] = useState("");
  const [date, setDate] = useState(todayIso());
  const [marks, setMarks] = useState<Record<string, Mark>>({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cached, setCached] = useState<RosterCache[]>([]);
  const [items, setItems] = useState<OutboxItem[]>([]);

  // Sections with rosters: from the server when online, from the phone when not.
  const sections = useQuery({
    queryKey: ["attendance-sections"],
    queryFn: async () => {
      const r = await api.get<{ data: { id: string; label: string; roster: RosterCache["roster"] }[] }>(
        "/attendance/sections",
      );
      await saveRosters(userId, r.data).catch(() => undefined);
      return r.data;
    },
    retry: false,
  });
  useEffect(() => {
    void getRosters(userId)
      .then(setCached)
      .catch(() => undefined);
  }, [userId, sections.data]);
  useEffect(() => startSync(userId), [userId]);
  useEffect(
    () =>
      onSyncStatus(() => {
        void outbox(userId)
          .then(setItems)
          .catch(() => undefined);
      }),
    [userId],
  );

  const list = sections.data ?? cached.map((c) => ({ id: c.sectionId, label: c.label, roster: c.roster }));
  useEffect(() => {
    if (!sectionId && list[0]) setSectionId(list[0].id);
  }, [list, sectionId]);
  const section = list.find((s) => s.id === sectionId);

  const saved = useQuery({
    queryKey: ["roll", sectionId, date],
    queryFn: () =>
      api.get<{
        version: number;
        students: { id: string; status: AttendanceStatus | null; reason: string | null }[];
      }>(`/attendance/roster?sectionId=${sectionId}&date=${date}`),
    enabled: !!sectionId && online,
    retry: false,
  });

  useEffect(() => {
    const next: Record<string, Mark> = {};
    for (const st of section?.roster ?? []) {
      const s = saved.data?.students.find((x) => x.id === st.id);
      next[st.id] = { status: s?.status ?? null, reason: s?.reason ?? "" };
    }
    setMarks(next);
  }, [section, saved.data]);

  const roster = section?.roster ?? [];
  // ATT-05: changing an earlier day's roll needs a reason.
  const [changeReason, setChangeReason] = useState("");
  const changesPast =
    date < todayIso() &&
    (saved.data?.version ?? 0) > 0 &&
    roster.some(
      (st) =>
        (saved.data?.students.find((x) => x.id === st.id)?.status ?? null) !== (marks[st.id]?.status ?? null),
    );
  const unmarked = roster.filter((s) => !marks[s.id]?.status).length;
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const m of Object.values(marks)) if (m.status) c[m.status] = (c[m.status] ?? 0) + 1;
    return c;
  }, [marks]);

  const setAll = () =>
    setMarks((m) =>
      Object.fromEntries(
        roster.map((s) => [s.id, { status: m[s.id]?.status ?? "present", reason: m[s.id]?.reason ?? "" }]),
      ),
    );

  const submit = async () => {
    setError(null);
    const missingReason = roster.find(
      (s) => marks[s.id]?.status === "excused" && !marks[s.id]?.reason.trim(),
    );
    if (unmarked > 0) return setError(t("attendance.markEveryone", { count: unmarked }));
    if (missingReason) return setError(t("attendance.reasonNeeded", { name: missingReason.name }));
    if (changesPast && changeReason.trim().length < 10) return setError(t("attendance.changeReasonNeeded"));
    setSaving(true);
    try {
      await queueRoll({
        userId,
        sectionId,
        sectionLabel: section!.label,
        date,
        baseVersion: saved.data?.version ?? 0,
        capturedAt: new Date().toISOString(),
        ...(changesPast ? { changeReason: changeReason.trim() } : {}),
        records: roster.map((s) => ({
          studentId: s.id,
          status: marks[s.id]!.status!,
          reason: marks[s.id]!.reason.trim() || null,
        })),
      });
      if (online) {
        const st = await syncOnce(userId);
        if (st.pending + st.conflicts + st.failed === 0) toast("success", t("attendance.sent"));
        else toast("danger", t("attendance.savedOnPhone"));
        await qc.invalidateQueries({ queryKey: ["roll", sectionId, date] });
        setChangeReason("");
      } else {
        toast("success", t("attendance.savedOnPhone"));
      }
    } catch (e) {
      setError(isApiError(e) ? e.message : t("error.INTERNAL"));
    } finally {
      setSaving(false);
    }
  };

  const problems = items.filter((i) => i.state !== "pending");
  const pending = items.filter((i) => i.state === "pending");

  return (
    <>
      <PageHeader title={t("nav.attendance")} help={t("help.attendance")} />
      {!online ? (
        <Alert tone="warning" title={t("attendance.offlineTitle")}>
          {t("attendance.offlineHelp")}
        </Alert>
      ) : null}
      {pending.length ? (
        <div className="mt-4">
          <Alert
            tone="info"
            action={
              online ? (
                <Button
                  size="sm"
                  variant="secondary"
                  icon={<RefreshCw className="h-4 w-4" aria-hidden />}
                  onClick={() => void syncOnce(userId)}
                >
                  {t("action.sendNow")}
                </Button>
              ) : null
            }
          >
            {t("attendance.notSent", { count: pending.length })}
          </Alert>
        </div>
      ) : null}
      {problems.map((i) => (
        <ProblemCard key={i.operationId} item={i} />
      ))}

      {sections.isLoading && !cached.length ? (
        <Skeleton className="mt-4 h-64" />
      ) : sections.error && !cached.length ? (
        <ErrorState error={sections.error} onRetry={() => void sections.refetch()} />
      ) : list.length === 0 ? (
        <Card className="mt-4">
          <EmptyState title={t("empty.sections")} />
        </Card>
      ) : (
        <Card className="mt-4">
          <CardBody className="grid gap-4 border-b border-surface-line sm:grid-cols-3">
            <Field label={t("form.class")} required>
              {(p) => (
                <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                  {list.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t("attendance.date")} required>
              {(p) => (
                <Input
                  {...p}
                  type="date"
                  max={todayIso()}
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                />
              )}
            </Field>
            <div className="flex items-end">
              <Button
                variant="secondary"
                className="w-full"
                icon={<CheckCheck className="h-5 w-5" aria-hidden />}
                onClick={setAll}
              >
                {t("attendance.markRestPresent")}
              </Button>
            </div>
          </CardBody>
          {saved.isLoading ? (
            <Skeleton className="m-4 h-40" />
          ) : (
            <ul className="divide-y divide-surface-line">
              {roster.map((s, i) => {
                const m = marks[s.id] ?? { status: null, reason: "" };
                return (
                  <li key={s.id} className="px-4 py-3 sm:px-5">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div className="min-w-0">
                        <span className="mr-2 text-sm text-ink-faint tabular-nums">{i + 1}.</span>
                        <span className="font-semibold">{s.name}</span>
                      </div>
                      <div role="radiogroup" aria-label={s.name} className="flex gap-1.5">
                        {STATUSES.map((o) => (
                          <button
                            key={o.code}
                            type="button"
                            role="radio"
                            aria-checked={m.status === o.code}
                            title={t(o.word)}
                            onClick={() => setMarks((x) => ({ ...x, [s.id]: { ...m, status: o.code } }))}
                            className={cn(
                              "h-11 min-w-11 rounded-lg border px-3 text-sm font-bold transition-colors",
                              m.status === o.code
                                ? o.on
                                : "border-surface-strong bg-white text-ink-soft hover:bg-surface-muted",
                            )}
                          >
                            <span aria-hidden className="sm:hidden">
                              {o.short}
                            </span>
                            <span className="hidden sm:inline">{t(o.word)}</span>
                          </button>
                        ))}
                      </div>
                    </div>
                    {m.status === "excused" ? (
                      <Input
                        className="mt-2"
                        placeholder={t("form.reason")}
                        aria-label={t("form.reason")}
                        value={m.reason}
                        onChange={(e) =>
                          setMarks((x) => ({ ...x, [s.id]: { ...m, reason: e.target.value } }))
                        }
                      />
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
          <div className="sticky bottom-0 flex flex-wrap items-center justify-between gap-3 border-t border-surface-line bg-white px-4 py-3 sm:px-5">
            <div className="flex flex-wrap gap-3 text-sm">
              {STATUSES.map((o) => (
                <span key={o.code}>
                  <span className="font-semibold">{counts[o.code] ?? 0}</span> {t(o.word)}
                </span>
              ))}
              {unmarked ? (
                <span className="font-semibold text-warning-ink">
                  {t("attendance.unmarked", { count: unmarked })}
                </span>
              ) : null}
            </div>
            <Button
              size="lg"
              variant="success"
              loading={saving}
              icon={
                online ? (
                  <Send className="h-5 w-5" aria-hidden />
                ) : (
                  <CloudOff className="h-5 w-5" aria-hidden />
                )
              }
              onClick={() => void submit()}
            >
              {online ? t("action.saveRoll") : t("attendance.saveOnPhone")}
            </Button>
          </div>
          {changesPast ? (
            <div className="px-4 pb-4">
              <Field label={t("attendance.changeReason")} hint={t("attendance.changeReasonHint")} required>
                {(p) => (
                  <Input {...p} value={changeReason} onChange={(e) => setChangeReason(e.target.value)} />
                )}
              </Field>
            </div>
          ) : null}
          {error ? (
            <div className="px-4 pb-4">
              <Alert tone="danger">{error}</Alert>
            </div>
          ) : null}
        </Card>
      )}
    </>
  );
}

function ProblemCard({ item }: { item: OutboxItem }) {
  return (
    <Card className="mt-4 border-warning">
      <CardHeader
        title={`${item.sectionLabel} · ${item.date}`}
        description={
          item.state === "conflict"
            ? t("attendance.conflictHelp")
            : (item.error ?? t("attendance.failedHelp"))
        }
      />
      <CardBody className="flex flex-wrap gap-2">
        {item.state === "conflict" ? (
          <>
            <Button size="sm" onClick={() => void keepMine(item)}>
              {t("action.keepMine")}
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void keepSaved(item)}>
              {t("action.keepSaved")}
            </Button>
          </>
        ) : (
          <Button size="sm" variant="danger" onClick={() => void keepSaved(item)}>
            {t("action.throwAway")}
          </Button>
        )}
      </CardBody>
    </Card>
  );
}
