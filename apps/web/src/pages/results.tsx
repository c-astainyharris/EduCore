// Class results for a period, semester or whole year, with release-all, print and Excel (RES-05, RES-07, RES-08).
import { useEffect, useMemo, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, FileSpreadsheet, Printer } from "lucide-react";
import { renderBroadsheet, type BroadsheetData } from "@educore/pdf/browser";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { useSession } from "@/services/session";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog, Dialog } from "@/components/ui/dialog";
import { Field, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useLevels, useYears } from "./setup";

type Scope = "period" | "semester" | "year";
interface Cell {
  display?: number;
  grade?: string;
  passed?: boolean;
  value?: string;
  rank?: number | null;
  state?: "not_enrolled" | "none" | "not_complete";
}
interface Results {
  classLabel: string;
  scope: Scope;
  scopeName: string;
  yearName: string;
  passMark: number;
  ranked: boolean;
  subjects: { id: string; code: string; name: string }[];
  subjectStatus: {
    subjectId: string;
    released: number;
    waiting: number;
    inProgress: number;
    total: number;
  }[];
  rows: {
    studentId: string;
    name: string;
    admissionNumber: string;
    left: boolean;
    cells: Record<string, Cell>;
    aggregate: number | null;
    average: string | null;
    failed: number;
    complete: boolean;
    position: number | null;
  }[];
}

const short = (c: Cell): number | "—" | "NE" | "NC" =>
  c.display ?? (c.state === "not_enrolled" ? "NE" : c.state === "none" ? "—" : "NC");
const cellTitle = (c: Cell) =>
  c.display !== undefined
    ? `${c.value}${c.grade ? ` · ${c.grade}` : ""}${c.rank ? ` · ${t("results.position")} ${c.rank}` : ""}`
    : c.state === "not_enrolled"
      ? t("results.notEnrolled")
      : c.state === "none"
        ? t("results.none")
        : t("results.notComplete");

export function ResultsPage() {
  const { can, feature, me } = useSession();
  const qc = useQueryClient();
  const toast = useToast();
  const { sectionId, choice, picker } = useClassAndTerm();
  const [scope, scopeId] = choice.split(":") as [Scope, string];
  const q = useQuery({
    queryKey: ["results", sectionId, choice],
    queryFn: () => api.get<Results>(`/results?sectionId=${sectionId}&scope=${scope}&scopeId=${scopeId}`),
    enabled: !!sectionId && !!scopeId,
  });

  const waiting = q.data?.subjectStatus.reduce((s, x) => s + x.waiting, 0) ?? 0;
  const [confirm, setConfirm] = useState(false);
  const releaseAll = useMutation({
    mutationFn: () =>
      api.post<{ released: number; skipped: unknown[] }>("/gradesheets/release-section", {
        sectionId,
        ...(scope === "period" ? { periodId: scopeId } : {}),
      }),
    onSuccess: async (r) => {
      setConfirm(false);
      toast("success", t("results.releasedCount", { released: r.released, skipped: r.skipped.length }));
      await qc.invalidateQueries({ queryKey: ["results"] });
      await qc.invalidateQueries({ queryKey: ["gradesheets"] });
    },
    onError: (e) => {
      setConfirm(false);
      toast("danger", isApiError(e) ? e.message : t("error.INTERNAL"));
    },
  });

  const [printHtml, setPrintHtml] = useState<string | null>(null);
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const print = () => {
    const d = q.data!;
    const data: BroadsheetData = {
      school: { name: me?.school?.name ?? "" },
      classLabel: d.classLabel,
      scopeName: d.scopeName,
      yearName: d.yearName,
      passMark: d.passMark,
      ranked: d.ranked,
      subjects: d.subjects,
      rows: d.rows.map((r) => ({
        name: r.name,
        admissionNumber: r.admissionNumber,
        left: r.left,
        marks: d.subjects.map((s) => short(r.cells[s.id]!)),
        aggregate: r.aggregate,
        average: r.average,
        position: r.position,
      })),
      printedOn: new Date().toISOString().slice(0, 10),
    };
    setPrintHtml(renderBroadsheet(data));
  };
  const [downloading, setDownloading] = useState(false);
  const downloadExcel = async () => {
    setDownloading(true);
    try {
      const res = await fetch(
        `/api/v1/broadsheets?sectionId=${sectionId}&scope=${scope}&scopeId=${scopeId}`,
        {
          credentials: "same-origin",
        },
      );
      if (!res.ok) throw new Error(String(res.status));
      const blob = await res.blob();
      const name =
        /filename="([^"]+)"/.exec(res.headers.get("Content-Disposition") ?? "")?.[1] ?? "Broadsheet.xlsx";
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = name;
      a.click();
      URL.revokeObjectURL(url);
    } catch {
      toast("danger", t("error.network"));
    } finally {
      setDownloading(false);
    }
  };

  const d = q.data;

  return (
    <>
      <PageHeader
        title={t("nav.results")}
        help={t("help.results")}
        action={
          d ? (
            <div className="flex flex-wrap gap-2">
              {can("grades.release") && waiting > 0 ? (
                <Button
                  icon={<CheckCheck className="h-5 w-5" aria-hidden />}
                  onClick={() => setConfirm(true)}
                >
                  {t("results.releaseAll")}
                </Button>
              ) : null}
              {d.rows.length ? (
                <Button
                  variant="secondary"
                  icon={<Printer className="h-5 w-5" aria-hidden />}
                  onClick={print}
                >
                  {t("results.print")}
                </Button>
              ) : null}
              {d.rows.length && can("report.read") && feature("report_cards") ? (
                <Button
                  variant="secondary"
                  loading={downloading}
                  icon={<FileSpreadsheet className="h-5 w-5" aria-hidden />}
                  onClick={() => void downloadExcel()}
                >
                  {t("results.excel")}
                </Button>
              ) : null}
            </div>
          ) : null
        }
      />
      {picker}

      {q.isLoading || !sectionId ? (
        <Skeleton className="h-64" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !d ? null : d.subjects.length === 0 ? (
        <Card>
          <EmptyState title={t("results.noSubjects")} />
        </Card>
      ) : (
        <>
          <StatusStrip d={d} />
          {d.rows.length === 0 ? (
            <Card>
              <EmptyState title={t("results.noStudents")} />
            </Card>
          ) : (
            <Card className="overflow-hidden">
              <div className="overflow-x-auto">
                <table className="min-w-full border-collapse text-sm tabular-nums">
                  <caption className="sr-only">
                    {d.classLabel} · {d.scopeName}
                  </caption>
                  <thead>
                    <tr className="border-b border-surface-line bg-surface-sunken text-left">
                      <th scope="col" className="sticky left-0 z-10 bg-surface-sunken px-3 py-2">
                        {t("students.name")}
                      </th>
                      {d.subjects.map((s) => (
                        <th key={s.id} scope="col" className="px-2 py-2 text-center" title={s.name}>
                          <abbr title={s.name} className="no-underline">
                            {s.code}
                          </abbr>
                        </th>
                      ))}
                      <th scope="col" className="px-2 py-2 text-center">
                        {t("results.aggregate")}
                      </th>
                      <th scope="col" className="px-2 py-2 text-center">
                        {t("results.average")}
                      </th>
                      {d.ranked ? (
                        <th scope="col" className="px-2 py-2 text-center">
                          {t("results.position")}
                        </th>
                      ) : null}
                    </tr>
                  </thead>
                  <tbody>
                    {d.rows.map((r) => (
                      <tr key={r.studentId} className="border-b border-surface-line last:border-0">
                        <th
                          scope="row"
                          className="sticky left-0 z-10 bg-surface px-3 py-2 text-left font-semibold"
                        >
                          {r.name}
                          {r.left ? (
                            <span className="ml-2">
                              <Badge variant="neutral">{t("results.left")}</Badge>
                            </span>
                          ) : null}
                          <div className="font-mono text-xs font-normal text-ink-soft">
                            {r.admissionNumber}
                          </div>
                        </th>
                        {d.subjects.map((s) => {
                          const c = r.cells[s.id]!;
                          const fail = c.display !== undefined && !c.passed;
                          return (
                            <td
                              key={s.id}
                              title={cellTitle(c)}
                              className={`px-2 py-2 text-center ${fail ? "font-bold text-danger" : c.display === undefined ? "text-ink-faint" : ""}`}
                            >
                              {short(c)}
                              {fail ? <span className="sr-only"> ({t("results.failed")})</span> : null}
                              {c.display === undefined ? (
                                <span className="sr-only"> ({cellTitle(c)})</span>
                              ) : null}
                            </td>
                          );
                        })}
                        <td className="px-2 py-2 text-center font-semibold">{r.aggregate ?? "—"}</td>
                        <td className="px-2 py-2 text-center font-semibold">{r.average ?? "—"}</td>
                        {d.ranked ? <td className="px-2 py-2 text-center">{r.position ?? "—"}</td> : null}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="border-t border-surface-line px-4 py-3 text-xs text-ink-soft">
                {t("results.legend", { mark: d.passMark })}
              </p>
            </Card>
          )}
        </>
      )}

      <ConfirmDialog
        open={confirm}
        onOpenChange={setConfirm}
        message={t("results.releaseAllConfirm", { count: waiting, class: d?.classLabel ?? "" })}
        confirmLabel={t("results.releaseAll")}
        loading={releaseAll.isPending}
        onConfirm={() => releaseAll.mutate()}
      />
      {printHtml ? (
        <Dialog
          open
          onOpenChange={(o) => !o && setPrintHtml(null)}
          title={t("results.print")}
          footer={
            <>
              <Button variant="secondary" onClick={() => setPrintHtml(null)}>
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
            title={t("results.print")}
            srcDoc={printHtml}
            sandbox="allow-same-origin allow-modals"
            className="h-[460px] w-full rounded-lg border border-surface-line bg-white"
          />
        </Dialog>
      ) : null}
    </>
  );
}

/** What is still waiting, per subject, so the principal knows why a semester is not complete. */
function StatusStrip({ d }: { d: Results }) {
  const name = (id: string) => d.subjects.find((s) => s.id === id)?.name ?? "";
  const waiting = d.subjectStatus.filter((s) => s.waiting > 0);
  const inProgress = d.subjectStatus.filter((s) => s.inProgress > 0);
  if (!waiting.length && !inProgress.length) {
    const any = d.subjectStatus.some((s) => s.released > 0);
    return any ? (
      <div className="mb-5">
        <Alert tone="success">{t("results.allReleased")}</Alert>
      </div>
    ) : null;
  }
  return (
    <div className="mb-5 flex flex-wrap gap-2">
      {waiting.map((s) => (
        <Badge key={`w${s.subjectId}`} variant="warning">
          {t("results.waiting", { subject: name(s.subjectId), count: s.waiting })}
        </Badge>
      ))}
      {inProgress.map((s) => (
        <Badge key={`p${s.subjectId}`} variant="neutral">
          {t("results.inProgress", { subject: name(s.subjectId), count: s.inProgress })}
        </Badge>
      ))}
    </div>
  );
}

/** Class and period/semester/year choice, shared by the results and report card pages. */
export function useClassAndTerm() {
  const levels = useLevels();
  const years = useYears();
  const year = years.data?.data.find((y) => y.status === "current") ?? years.data?.data[0];
  const [sectionId, setSectionId] = useState("");
  const [choice, setChoice] = useState(""); // "period:<id>" | "semester:<id>" | "year:<id>"
  useEffect(() => {
    const first = levels.data?.data.flatMap((l) => l.classes.flatMap((c) => c.sections))[0];
    if (!sectionId && first) setSectionId(first.id);
  }, [levels.data, sectionId]);
  useEffect(() => {
    if (choice || !year) return;
    const today = new Date().toISOString().slice(0, 10);
    const sem = year.semesters.find(
      (s) => String(s.startsOn).slice(0, 10) <= today && String(s.endsOn).slice(0, 10) >= today,
    );
    setChoice(sem ? `semester:${sem.id}` : `year:${year.id}`);
  }, [year, choice]);
  const options = useMemo(() => {
    if (!year) return [];
    return [
      ...year.semesters.flatMap((s) => [
        ...s.periods.map((p) => ({ value: `period:${p.id}`, label: p.name, group: s.name })),
        { value: `semester:${s.id}`, label: s.name, group: s.name },
      ]),
      { value: `year:${year.id}`, label: `${t("results.wholeYear")} ${year.name}`, group: year.name },
    ];
  }, [year]);
  const groups = [...new Set(options.map((o) => o.group))];
  const picker = (
    <Card className="mb-5">
      <CardBody className="grid gap-4 sm:grid-cols-2">
        <Field label={t("results.class")} required>
          {(p) => (
            <Select {...p} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
              {(levels.data?.data ?? []).map((l) => (
                <optgroup key={l.id} label={l.name}>
                  {l.classes
                    .flatMap((c) => c.sections)
                    .map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
        <Field label={t("results.for")} required>
          {(p) => (
            <Select {...p} value={choice} onChange={(e) => setChoice(e.target.value)}>
              {groups.map((g) => (
                <optgroup key={g} label={g}>
                  {options
                    .filter((o) => o.group === g)
                    .map((o) => (
                      <option key={o.value} value={o.value}>
                        {o.label}
                      </option>
                    ))}
                </optgroup>
              ))}
            </Select>
          )}
        </Field>
      </CardBody>
    </Card>
  );
  const [scope, scopeId] = choice.split(":") as [Scope, string];
  return { sectionId, choice, scope, scopeId, picker };
}
