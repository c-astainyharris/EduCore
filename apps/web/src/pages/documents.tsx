// Report cards (made from released grades) and the transcript preview. Signature lines and the
// stamp area stay blank on every printout: nothing is ever faked.
import { useMemo, useState, type ReactNode } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Printer, RefreshCw, Search } from "lucide-react";
import {
  renderReportCard,
  renderTranscript,
  type ReportCardData,
  type TranscriptData,
} from "@educore/pdf/browser";
import { api, isApiError } from "@/services/api";
import { Badge } from "@/components/ui/badge";
import { Dialog } from "@/components/ui/dialog";
import { DataTable } from "@/components/ui/table";
import { EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Input, Select } from "@/components/ui/form";
import { useToast } from "@/components/ui/toast";
import { useClassAndTerm } from "./results";
import { fullName, useStudentSearch } from "./students";
import { t } from "@/words";
import { PdfDownloadButton } from "@/components/PdfDownload";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";

function Preview({
  html,
  title,
  landscape,
  notice,
}: {
  html: string;
  title: string;
  landscape?: boolean;
  notice?: string;
}) {
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  return (
    <Card>
      <CardBody className="flex items-center justify-between gap-3 border-b border-surface-line">
        <span className="text-sm text-ink-soft">{notice ?? t("docs.sampleNotice")}</span>
        <Button
          size="sm"
          variant="secondary"
          icon={<Printer className="h-4 w-4" aria-hidden />}
          onClick={() => frame?.contentWindow?.print()}
        >
          {t("action.printA4")}
        </Button>
      </CardBody>
      <div className="overflow-auto bg-surface-muted p-4">
        <iframe
          ref={setFrame}
          title={title}
          srcDoc={html}
          sandbox="allow-same-origin allow-modals"
          className={`mx-auto block bg-white shadow-card ${landscape ? "h-[620px] w-[1100px]" : "h-[1100px] w-[800px]"}`}
        />
      </div>
    </Card>
  );
}

interface CardRow {
  studentId: string;
  name: string;
  admissionNumber: string;
  state: "ready" | "not_complete" | "not_enrolled";
  missing: string[];
  card: { id: string; reference: string; version: number; issuedOn: string } | null;
}

/**
 * Report cards of a class (RES-07, D59). The system makes each card when the principal releases
 * the last subject of a student's term; teachers never make cards. School-wide staff print them
 * and can make them again after a change (attendance, conduct); old versions are kept.
 */
export function ReportCardsPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const { sectionId, choice, scope, scopeId, picker } = useClassAndTerm();
  const q = useQuery({
    queryKey: ["report-cards", sectionId, choice],
    queryFn: () =>
      api.get<{ termName: string; rows: CardRow[] }>(
        `/report-cards?sectionId=${sectionId}&scope=${scope}&scopeId=${scopeId}`,
      ),
    enabled: !!sectionId && !!scopeId,
  });
  const [open, setOpen] = useState<string | null>(null);
  const remake = useMutation({
    mutationFn: () =>
      api.post<{ made: number; new_version: number; unchanged: number; not_complete: number }>(
        "/report-cards/batch",
        { sectionId, scope, scopeId },
      ),
    onSuccess: async (r) => {
      toast(
        "success",
        t("cards.madeResult", {
          made: r.made,
          updated: r.new_version,
          same: r.unchanged,
          waiting: r.not_complete,
        }),
      );
      await qc.invalidateQueries({ queryKey: ["report-cards"] });
    },
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  const rows = q.data?.rows ?? [];
  const ready = rows.filter((r) => r.state === "ready").length;
  return (
    <>
      <PageHeader
        title={t("nav.reportCards")}
        help={t("help.reportCards")}
        action={
          ready ? (
            <Button
              variant="secondary"
              loading={remake.isPending}
              icon={<RefreshCw className="h-5 w-5" aria-hidden />}
              onClick={() => remake.mutate()}
            >
              {t("cards.makeAgain")}
            </Button>
          ) : null
        }
      />
      {picker}
      <div className="mb-5">
        <Alert tone="info">{t("cards.howMade")}</Alert>
      </div>
      <Card>
        {q.isLoading || !sectionId ? (
          <Skeleton className="m-4 h-40" />
        ) : q.error ? (
          <ErrorState error={q.error} onRetry={() => void q.refetch()} />
        ) : rows.length === 0 ? (
          <EmptyState title={t("results.noStudents")} />
        ) : (
          <DataTable
            rows={rows}
            rowKey={(r) => r.studentId}
            mobileTitle={(r) => r.name}
            columns={[
              {
                key: "name",
                header: t("students.name"),
                cell: (r) => (
                  <span>
                    <span className="font-semibold">{r.name}</span>
                    <span className="block font-mono text-xs text-ink-soft">{r.admissionNumber}</span>
                  </span>
                ),
                hideOnMobile: true,
              },
              {
                key: "state",
                header: t("status.label"),
                cell: (r) =>
                  r.card ? (
                    <Badge variant="success">{t("cards.ready")}</Badge>
                  ) : r.state === "not_enrolled" ? (
                    <Badge variant="neutral">{t("results.notEnrolled")}</Badge>
                  ) : (
                    <span className="text-sm">
                      <Badge variant="warning">{t("cards.waiting")}</Badge>
                      {r.missing.length ? (
                        <span className="mt-1 block text-xs text-ink-soft">
                          {t("cards.waitingFor", { subjects: r.missing.join(", ") })}
                        </span>
                      ) : null}
                    </span>
                  ),
              },
              {
                key: "ref",
                header: t("cards.reference"),
                cell: (r) =>
                  r.card ? (
                    <span className="font-mono text-xs">
                      {r.card.reference}
                      {r.card.version > 1 ? ` · ${t("cards.version", { n: r.card.version })}` : ""}
                    </span>
                  ) : (
                    "—"
                  ),
              },
              {
                key: "act",
                header: <span className="sr-only">{t("action.more")}</span>,
                cell: (r) =>
                  r.card ? (
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Printer className="h-4 w-4" aria-hidden />}
                      onClick={() => setOpen(r.card!.id)}
                    >
                      {t("cards.viewPrint")}
                    </Button>
                  ) : null,
              },
            ]}
          />
        )}
      </Card>
      {open ? <StaffCardDialog id={open} onClose={() => setOpen(null)} onPick={setOpen} /> : null}
    </>
  );
}

function StaffCardDialog({
  id,
  onClose,
  onPick,
}: {
  id: string;
  onClose: () => void;
  onPick: (id: string) => void;
}) {
  const q = useQuery({
    queryKey: ["report-card", id],
    queryFn: () =>
      api.get<{ snapshot: ReportCardData; versions: { id: string; version: number; issuedOn: string }[] }>(
        `/report-cards/${id}`,
      ),
  });
  return (
    <CardPrintDialog
      title={q.data ? `${q.data.snapshot.student.name} · ${q.data.snapshot.reference}` : t("nav.reportCards")}
      snapshot={q.data?.snapshot}
      error={q.error}
      onClose={onClose}
      pdfPath={`/report-cards/${id}/pdf`}
      extra={
        q.data && q.data.versions.length > 1 ? (
          <Field label={t("cards.versions")}>
            {(p) => (
              <Select {...p} value={id} onChange={(e) => onPick(e.target.value)}>
                {q.data!.versions.map((v, i) => (
                  <option key={v.id} value={v.id}>
                    {t("cards.version", { n: v.version })} · {v.issuedOn}
                    {i > 0 ? ` · ${t("pdf.replaced")}` : ""}
                  </option>
                ))}
              </Select>
            )}
          </Field>
        ) : null
      }
    />
  );
}

/** Shows a stored report card in the print layout, with a Print button. Used by staff, parents and students. */
export function CardPrintDialog({
  title,
  snapshot,
  error,
  onClose,
  extra,
  pdfPath,
}: {
  title: string;
  snapshot?: ReportCardData;
  error?: unknown;
  onClose: () => void;
  extra?: ReactNode;
  /** Where to ask for the kept PDF's download link (D67). */
  pdfPath?: string;
}) {
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  const html = useMemo(() => (snapshot ? renderReportCard(snapshot) : null), [snapshot]);
  return (
    <Dialog
      open
      onOpenChange={(o) => !o && onClose()}
      title={title}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("action.close")}
          </Button>
          {pdfPath && html ? <PdfDownloadButton path={pdfPath} size="md" /> : null}
          <Button
            disabled={!html}
            icon={<Printer className="h-4 w-4" aria-hidden />}
            onClick={() => frame?.contentWindow?.print()}
          >
            {t("action.printA4")}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        {extra}
        {error ? (
          <ErrorState error={error} />
        ) : html ? (
          <iframe
            ref={setFrame}
            title={t("nav.reportCards")}
            srcDoc={html}
            sandbox="allow-same-origin allow-modals"
            className="h-[460px] w-full rounded-lg border border-surface-line bg-white"
          />
        ) : (
          <Skeleton className="h-[460px]" />
        )}
      </div>
    </Dialog>
  );
}

/**
 * Transcript of the years recorded in EduCore (RES-07). Pick a student; the document is made
 * from released results, old-school marks and promotion decisions on the spot.
 */
export function TranscriptsPage() {
  const [q, setQ] = useState("");
  const [studentId, setStudentId] = useState<string | null>(null);
  const search = useStudentSearch(q);
  const tq = useQuery({
    queryKey: ["transcript", studentId],
    queryFn: () => api.get<TranscriptData>(`/students/${studentId}/transcript`),
    enabled: !!studentId,
  });
  const html = useMemo(() => (tq.data ? renderTranscript(tq.data) : null), [tq.data]);
  return (
    <>
      <PageHeader title={t("nav.transcripts")} help={t("help.transcripts")} />
      <Card className="mb-4">
        <CardBody>
          <label className="relative block max-w-md">
            <span className="sr-only">{t("students.search")}</span>
            <Search
              className="pointer-events-none absolute left-3 top-1/2 h-5 w-5 -translate-y-1/2 text-ink-faint"
              aria-hidden
            />
            <Input
              className="pl-10"
              placeholder={t("students.search")}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              type="search"
            />
          </label>
          {q.trim() ? (
            <ul className="mt-3 divide-y divide-surface-line">
              {(search.data?.data ?? []).map((s) => (
                <li key={s.id}>
                  <button
                    type="button"
                    className={`flex w-full items-center justify-between px-2 py-2 text-left text-sm hover:bg-surface-muted ${s.id === studentId ? "font-semibold" : ""}`}
                    onClick={() => setStudentId(s.id)}
                  >
                    <span>{fullName(s)}</span>
                    <span className="font-mono text-xs text-ink-soft">{s.admissionNumber}</span>
                  </button>
                </li>
              ))}
              {search.data && search.data.data.length === 0 ? (
                <li className="px-2 py-3 text-sm text-ink-soft">{t("empty.searchNoMatch")}</li>
              ) : null}
            </ul>
          ) : null}
        </CardBody>
      </Card>
      {!studentId ? (
        <EmptyState title={t("docs.pickStudent")} />
      ) : tq.isLoading ? (
        <Skeleton className="h-[1100px]" />
      ) : tq.error ? (
        <ErrorState error={tq.error} onRetry={() => void tq.refetch()} />
      ) : html ? (
        <Preview html={html} title={t("nav.transcripts")} notice={t("docs.transcriptNotice")} />
      ) : null}
    </>
  );
}
