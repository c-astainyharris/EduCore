// Attendance reports (13.3, ATT-09; D63): one day by class, a class's monthly register, and one
// student's history. Each can be printed (A4) or downloaded as Excel or CSV.
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { FileSpreadsheet, FileText, Printer } from "lucide-react";
import { renderTableReport, type TableReportData } from "@educore/pdf/browser";
import { t } from "@/words";
import { api } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge, StatusBadge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select } from "@/components/ui/form";
import { Tabs } from "@/components/ui/tabs";
import { useToast } from "@/components/ui/toast";

const today = () => new Date().toISOString().slice(0, 10);
type Counts = { present: number; absent: number; late: number; excused: number };

/** Download a file from the API (Excel or CSV) with the browser's normal save. */
export async function downloadFrom(url: string, fallbackName: string): Promise<void> {
  const res = await fetch(url, { credentials: "same-origin" });
  if (!res.ok) throw new Error(String(res.status));
  const blob = await res.blob();
  const name = /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? fallbackName;
  const href = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = href;
  a.download = name;
  a.click();
  URL.revokeObjectURL(href);
}

/** Print, Excel and CSV buttons shared by the three reports. */
function ReportActions({ url, name, print }: { url: string; name: string; print: () => TableReportData }) {
  const toast = useToast();
  const [html, setHtml] = useState<string | null>(null);
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const [busy, setBusy] = useState<"xlsx" | "csv" | null>(null);
  const get = async (format: "xlsx" | "csv") => {
    setBusy(format);
    try {
      await downloadFrom(
        `/api/v1${url}${url.includes("?") ? "&" : "?"}format=${format}`,
        `${name}.${format}`,
      );
    } catch {
      toast("danger", t("error.network"));
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        size="sm"
        variant="secondary"
        icon={<Printer className="h-4 w-4" aria-hidden />}
        onClick={() => setHtml(renderTableReport(print()))}
      >
        {t("attRep.print")}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        loading={busy === "xlsx"}
        icon={<FileSpreadsheet className="h-4 w-4" aria-hidden />}
        onClick={() => void get("xlsx")}
      >
        {t("attRep.excel")}
      </Button>
      <Button
        size="sm"
        variant="secondary"
        loading={busy === "csv"}
        icon={<FileText className="h-4 w-4" aria-hidden />}
        onClick={() => void get("csv")}
      >
        {t("attRep.csv")}
      </Button>
      {html ? (
        <Dialog
          open
          onOpenChange={(o) => !o && setHtml(null)}
          title={t("attRep.print")}
          footer={
            <>
              <Button variant="secondary" onClick={() => setHtml(null)}>
                {t("action.close")}
              </Button>
              <Button
                icon={<Printer className="h-4 w-4" aria-hidden />}
                onClick={() => frame?.contentWindow?.print()}
              >
                {t("action.printA4")}
              </Button>
            </>
          }
        >
          <iframe
            ref={setFrame}
            title={t("attRep.print")}
            srcDoc={html}
            sandbox="allow-same-origin allow-modals"
            className="h-[460px] w-full rounded-lg border border-surface-line bg-white"
          />
        </Dialog>
      ) : null}
    </div>
  );
}

type Tab = "daily" | "monthly" | "student";

export function AttendanceReportsPage() {
  const [tab, setTab] = useState<Tab>("daily");
  return (
    <>
      <PageHeader title={t("nav.attendanceReports")} help={t("help.attendanceReports")} />
      <Tabs
        tabs={[
          { key: "daily", label: t("attRep.daily") },
          { key: "monthly", label: t("attRep.monthly") },
          { key: "student", label: t("attRep.student") },
        ]}
        value={tab}
        onChange={setTab}
      >
        {tab === "daily" ? <Daily /> : null}
        {tab === "monthly" ? <Monthly /> : null}
        {tab === "student" ? <StudentHistory /> : null}
      </Tabs>
    </>
  );
}

const useSchoolName = () => useSession().me?.school?.name ?? "";

// ------------------------------------------------------------------ daily

interface DailyData {
  date: string;
  schoolDay: boolean;
  dueBy: string;
  rows: ({
    sectionId: string;
    label: string;
    enrolled: number;
    rollTaken: boolean;
    rate: string | null;
  } & Counts)[];
  totals: Counts;
  rate: string | null;
  noRoll: string[];
  repeated: { studentId: string; name: string; classLabel: string; days: number }[];
}

function Daily() {
  const school = useSchoolName();
  const [date, setDate] = useState(today());
  const url = `/attendance/reports/daily?date=${date}`;
  const q = useQuery({
    queryKey: ["att-daily", date],
    queryFn: () => api.get<DailyData>(url),
    enabled: !!date,
  });
  const d = q.data;
  return (
    <div className="space-y-5">
      <Card>
        <CardBody className="flex flex-wrap items-end justify-between gap-4">
          <Field label={t("attRep.date")}>
            {(p) => (
              <Input
                {...p}
                type="date"
                max={today()}
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="max-w-[12rem]"
              />
            )}
          </Field>
          {d && d.rows.length ? (
            <ReportActions
              url={url}
              name={`Attendance ${date}`}
              print={() => ({
                school: { name: school },
                title: t("attRep.dailyTitle", { date }),
                subtitle: d.rate ? t("attRep.rateLine", { rate: d.rate }) : null,
                header: [
                  t("results.class"),
                  t("attRep.students"),
                  t("attRep.rollTaken"),
                  "P",
                  "L",
                  "A",
                  "E",
                  "%",
                ],
                rows: d.rows.map((r) => [
                  r.label,
                  r.enrolled,
                  r.rollTaken ? t("attRep.yes") : t("attRep.no"),
                  r.present,
                  r.late,
                  r.absent,
                  r.excused,
                  r.rate,
                ]),
                footnote: d.repeated.length
                  ? `${t("attRep.oftenAbsent")}: ${d.repeated.map((r) => `${r.name} (${r.classLabel}, ${r.days})`).join("; ")}`
                  : null,
                printedOn: today(),
              })}
            />
          ) : null}
        </CardBody>
      </Card>
      {q.error ? (
        <ErrorState error={q.error} />
      ) : !d ? (
        <Skeleton className="h-40" />
      ) : !d.schoolDay ? (
        <Alert tone="info">{t("attRep.notSchoolDay")}</Alert>
      ) : (
        <>
          <div className="grid gap-5 md:grid-cols-3">
            <Card>
              <CardBody>
                <div className="text-sm text-ink-soft">{t("attRep.presentRate")}</div>
                <div className="text-3xl font-bold">{d.rate ? `${d.rate}%` : "—"}</div>
                <div className="text-sm text-ink-soft">
                  P {d.totals.present} · L {d.totals.late} · A {d.totals.absent} · E {d.totals.excused}
                </div>
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-sm text-ink-soft">{t("attRep.noRollBy", { time: d.dueBy })}</div>
                {d.noRoll.length ? (
                  <ul className="mt-1 flex flex-wrap gap-1">
                    {d.noRoll.map((l) => (
                      <li key={l}>
                        <Badge variant="warning">{l}</Badge>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-1 font-semibold">{t("attRep.noneMissing")}</div>
                )}
              </CardBody>
            </Card>
            <Card>
              <CardBody>
                <div className="text-sm text-ink-soft">{t("attRep.oftenAbsent")}</div>
                {d.repeated.length ? (
                  <ul className="mt-1 space-y-1 text-sm">
                    {d.repeated.map((r) => (
                      <li key={r.studentId}>
                        <b>{r.name}</b> · {r.classLabel} · {t("attRep.daysOf10", { n: r.days })}
                      </li>
                    ))}
                  </ul>
                ) : (
                  <div className="mt-1 font-semibold">{t("attRep.noneOften")}</div>
                )}
              </CardBody>
            </Card>
          </div>
          <Card className="overflow-x-auto">
            {d.rows.length === 0 ? (
              <EmptyState title={t("attRep.noClasses")} />
            ) : (
              <table className="min-w-full text-sm tabular-nums">
                <caption className="sr-only">{t("attRep.dailyTitle", { date: d.date })}</caption>
                <thead>
                  <tr className="border-b border-surface-line bg-surface-sunken text-left">
                    <th scope="col" className="px-3 py-2">
                      {t("results.class")}
                    </th>
                    <th scope="col" className="px-2 py-2 text-center">
                      {t("attRep.students")}
                    </th>
                    <th scope="col" className="px-2 py-2 text-center">
                      {t("attRep.rollTaken")}
                    </th>
                    {(["present", "late", "absent", "excused"] as const).map((k) => (
                      <th key={k} scope="col" className="px-2 py-2 text-center">
                        {t(`status.${k}`)}
                      </th>
                    ))}
                    <th scope="col" className="px-2 py-2 text-center">
                      %
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {d.rows.map((r) => (
                    <tr key={r.sectionId} className="border-b border-surface-line last:border-0">
                      <th scope="row" className="px-3 py-2 text-left font-semibold">
                        {r.label}
                      </th>
                      <td className="px-2 py-2 text-center">{r.enrolled}</td>
                      <td className="px-2 py-2 text-center">
                        {r.rollTaken ? (
                          <Badge variant="success">{t("attRep.yes")}</Badge>
                        ) : (
                          <Badge variant="warning">{t("attRep.no")}</Badge>
                        )}
                      </td>
                      <td className="px-2 py-2 text-center">{r.present}</td>
                      <td className="px-2 py-2 text-center">{r.late}</td>
                      <td className={`px-2 py-2 text-center ${r.absent ? "font-bold text-danger" : ""}`}>
                        {r.absent}
                      </td>
                      <td className="px-2 py-2 text-center">{r.excused}</td>
                      <td className="px-2 py-2 text-center font-semibold">{r.rate ?? "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </Card>
        </>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ monthly

const useMySections = () =>
  useQuery({
    queryKey: ["att-sections"],
    queryFn: () =>
      api.get<{
        data: {
          id: string;
          label: string;
          roster: { id: string; name: string; admissionNumber: string }[];
        }[];
      }>("/attendance/sections"),
  });

interface MonthlyData {
  classLabel: string;
  month: string;
  days: string[];
  missing: string[];
  rows: ({
    studentId: string;
    name: string;
    admissionNumber: string;
    marks: string[];
    rate: string | null;
  } & Counts)[];
}

function Monthly() {
  const school = useSchoolName();
  const sections = useMySections();
  const [sectionId, setSectionId] = useState("");
  const [month, setMonth] = useState(today().slice(0, 7));
  useEffect(() => {
    if (!sectionId && sections.data?.data[0]) setSectionId(sections.data.data[0].id);
  }, [sections.data, sectionId]);
  const url = `/attendance/reports/monthly?sectionId=${sectionId}&month=${month}`;
  const q = useQuery({
    queryKey: ["att-monthly", sectionId, month],
    queryFn: () => api.get<MonthlyData>(url),
    enabled: !!sectionId && !!month,
  });
  const d = q.data;
  return (
    <div className="space-y-5">
      <Card>
        <CardBody className="flex flex-wrap items-end justify-between gap-4">
          <div className="flex flex-wrap gap-4">
            <Field label={t("results.class")}>
              {(p) => (
                <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                  {(sections.data?.data ?? []).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.label}
                    </option>
                  ))}
                </Select>
              )}
            </Field>
            <Field label={t("attRep.month")}>
              {(p) => (
                <Input
                  {...p}
                  type="month"
                  max={today().slice(0, 7)}
                  value={month}
                  onChange={(e) => setMonth(e.target.value)}
                />
              )}
            </Field>
          </div>
          {d && d.rows.length ? (
            <ReportActions
              url={url}
              name={`Attendance ${d.classLabel} ${month}`}
              print={() => ({
                school: { name: school },
                title: t("attRep.monthlyTitle", { class: d.classLabel, month }),
                subtitle: t("attRep.monthLine", { days: d.days.length, missing: d.missing.length }),
                header: [t("students.name"), ...d.days.map((x) => x.slice(8, 10)), "P", "L", "A", "E", "%"],
                rows: d.rows.map((r) => [r.name, ...r.marks, r.present, r.late, r.absent, r.excused, r.rate]),
                highlight: d.rows.flatMap((r, ri) =>
                  r.marks.flatMap((m, ci) => (m === "A" ? [`${ri}:${ci + 1}`] : [])),
                ),
                footnote: t("attRep.key"),
                printedOn: today(),
                landscape: true,
              })}
            />
          ) : null}
        </CardBody>
      </Card>
      {q.error ? (
        <ErrorState error={q.error} />
      ) : !d ? (
        <Skeleton className="h-40" />
      ) : !d.rows.length ? (
        <Card>
          <EmptyState title={t("results.noStudents")} />
        </Card>
      ) : (
        <Card className="overflow-x-auto">
          <table className="min-w-full text-sm tabular-nums">
            <caption className="sr-only">
              {t("attRep.monthlyTitle", { class: d.classLabel, month: d.month })}
            </caption>
            <thead>
              <tr className="border-b border-surface-line bg-surface-sunken">
                <th scope="col" className="sticky left-0 bg-surface-sunken px-3 py-2 text-left">
                  {t("students.name")}
                </th>
                {d.days.map((x) => (
                  <th
                    key={x}
                    scope="col"
                    className={`px-1 py-2 text-center ${d.missing.includes(x) ? "text-warning" : ""}`}
                    title={x}
                  >
                    {x.slice(8, 10)}
                  </th>
                ))}
                {["P", "L", "A", "E", "%"].map((h) => (
                  <th key={h} scope="col" className="px-2 py-2 text-center">
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {d.rows.map((r) => (
                <tr key={r.studentId} className="border-b border-surface-line last:border-0">
                  <th scope="row" className="sticky left-0 bg-surface px-3 py-2 text-left font-semibold">
                    {r.name}
                  </th>
                  {r.marks.map((m, i) => (
                    <td
                      key={i}
                      className={`px-1 py-2 text-center ${m === "A" ? "font-bold text-danger" : m === "·" ? "text-ink-faint" : ""}`}
                    >
                      {m}
                    </td>
                  ))}
                  <td className="px-2 py-2 text-center">{r.present}</td>
                  <td className="px-2 py-2 text-center">{r.late}</td>
                  <td className="px-2 py-2 text-center">{r.absent}</td>
                  <td className="px-2 py-2 text-center">{r.excused}</td>
                  <td className="px-2 py-2 text-center font-semibold">{r.rate ?? "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="border-t border-surface-line px-4 py-3 text-xs text-ink-soft">{t("attRep.key")}</p>
        </Card>
      )}
    </div>
  );
}

// ------------------------------------------------------------------ one student

interface StudentData {
  student: { id: string; name: string; admissionNumber: string };
  from: string;
  to: string;
  totals: Counts;
  rate: string | null;
  noRoll: number;
  records: { date: string; status: string; reason: string | null; classLabel: string }[];
}

function StudentHistory() {
  const school = useSchoolName();
  const sections = useMySections();
  const [sectionId, setSectionId] = useState("");
  const [studentId, setStudentId] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState(today());
  useEffect(() => {
    if (!sectionId && sections.data?.data[0]) setSectionId(sections.data.data[0].id);
  }, [sections.data, sectionId]);
  const roster = sections.data?.data.find((s) => s.id === sectionId)?.roster ?? [];
  useEffect(() => setStudentId(roster[0]?.id ?? ""), [sectionId, sections.data]); // eslint-disable-line react-hooks/exhaustive-deps
  const url = `/attendance/reports/student?studentId=${studentId}${from ? `&from=${from}` : ""}${to ? `&to=${to}` : ""}`;
  const q = useQuery({
    queryKey: ["att-student", studentId, from, to],
    queryFn: () => api.get<StudentData>(url),
    enabled: !!studentId,
  });
  const d = q.data;
  return (
    <div className="space-y-5">
      <Card>
        <CardBody className="grid gap-4 md:grid-cols-4">
          <Field label={t("results.class")}>
            {(p) => (
              <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                {(sections.data?.data ?? []).map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("attRep.studentPick")}>
            {(p) => (
              <Select {...p} value={studentId} onChange={(e) => setStudentId(e.target.value)}>
                {roster.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </Select>
            )}
          </Field>
          <Field label={t("attRep.from")} hint={t("attRep.fromHint")}>
            {(p) => (
              <Input
                {...p}
                type="date"
                max={today()}
                value={from}
                onChange={(e) => setFrom(e.target.value)}
              />
            )}
          </Field>
          <Field label={t("attRep.to")}>
            {(p) => (
              <Input {...p} type="date" max={today()} value={to} onChange={(e) => setTo(e.target.value)} />
            )}
          </Field>
        </CardBody>
      </Card>
      {!studentId ? (
        <Card>
          <EmptyState title={t("results.noStudents")} />
        </Card>
      ) : q.error ? (
        <ErrorState error={q.error} />
      ) : !d ? (
        <Skeleton className="h-40" />
      ) : (
        <Card>
          <CardBody className="flex flex-wrap items-start justify-between gap-4 border-b border-surface-line">
            <div>
              <div className="text-lg font-bold">{d.student.name}</div>
              <div className="text-sm text-ink-soft">
                {d.student.admissionNumber} · {d.from} → {d.to}
              </div>
              <div className="mt-2 text-sm">
                {t("attRep.presentRate")}: <b>{d.rate ? `${d.rate}%` : "—"}</b> · P {d.totals.present} · L{" "}
                {d.totals.late} · A {d.totals.absent} · E {d.totals.excused} ·{" "}
                {t("attRep.noRollDays", { n: d.noRoll })}
              </div>
            </div>
            <ReportActions
              url={url}
              name={`Attendance ${d.student.admissionNumber}`}
              print={() => ({
                school: { name: school },
                title: t("attRep.studentTitle", { name: d.student.name }),
                subtitle: `${d.student.admissionNumber} · ${d.from} → ${d.to} · ${t("attRep.rateLine", { rate: d.rate ?? "—" })}`,
                header: [t("attRep.date"), t("results.class"), t("status.label"), t("form.reason")],
                rows: d.records.map((r) => [
                  r.date,
                  r.classLabel,
                  t(`status.${r.status}` as never),
                  r.reason,
                ]),
                highlight: d.records.flatMap((r, i) => (r.status === "absent" ? [`${i}:2`] : [])),
                footnote: `P ${d.totals.present} · L ${d.totals.late} · A ${d.totals.absent} · E ${d.totals.excused} · ${t("attRep.noRollDays", { n: d.noRoll })}`,
                printedOn: today(),
              })}
            />
          </CardBody>
          {d.records.length === 0 ? (
            <EmptyState title={t("empty.attendance")} />
          ) : (
            <ul className="divide-y divide-surface-line">
              {d.records.map((r) => (
                <li
                  key={r.date}
                  className="flex flex-wrap items-center justify-between gap-2 px-5 py-2 text-sm"
                >
                  <span>
                    <b>{r.date}</b> · {r.classLabel}
                    {r.reason ? <span className="text-ink-soft"> · {r.reason}</span> : null}
                  </span>
                  <StatusBadge status={r.status} />
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
