// Report cards and transcripts: preview of the real print templates with clearly fictional
// sample data. Signature lines and the stamp area stay blank: nothing is ever faked.
import { useMemo, useState } from "react";
import { Printer } from "lucide-react";
import {
  SAMPLE_RATING_CARD,
  SAMPLE_REPORT_CARD,
  SAMPLE_TRANSCRIPT,
  renderRatingReportCard,
  renderReportCard,
  renderTranscript,
} from "@educore/pdf/browser";
import { t } from "@/words";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";

function Preview({ html, title, landscape }: { html: string; title: string; landscape?: boolean }) {
  const [frame, setFrame] = useState<HTMLIFrameElement | null>(null);
  return (
    <Card>
      <CardBody className="flex items-center justify-between gap-3 border-b border-surface-line">
        <span className="text-sm text-ink-soft">{t("docs.sampleNotice")}</span>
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

export function ReportCardsPage() {
  const [kind, setKind] = useState<"number" | "rating">("number");
  const html = useMemo(
    () =>
      kind === "number" ? renderReportCard(SAMPLE_REPORT_CARD) : renderRatingReportCard(SAMPLE_RATING_CARD),
    [kind],
  );
  return (
    <>
      <PageHeader
        title={t("nav.reportCards")}
        help={t("help.reportCards")}
        action={
          <>
            <Button
              size="sm"
              variant={kind === "number" ? "primary" : "secondary"}
              onClick={() => setKind("number")}
            >
              {t("docs.gradeLevels")}
            </Button>
            <Button
              size="sm"
              variant={kind === "rating" ? "primary" : "secondary"}
              onClick={() => setKind("rating")}
            >
              {t("docs.nurseryKg")}
            </Button>
          </>
        }
      />
      <div className="mb-4">
        <Alert tone="info">{t("docs.notReadyYet")}</Alert>
      </div>
      <Preview html={html} title={t("nav.reportCards")} landscape={kind === "number"} />
    </>
  );
}

export function TranscriptsPage() {
  const html = useMemo(() => renderTranscript(SAMPLE_TRANSCRIPT), []);
  return (
    <>
      <PageHeader title={t("nav.transcripts")} help={t("help.transcripts")} />
      <div className="mb-4">
        <Alert tone="info">{t("docs.notReadyYet")}</Alert>
      </div>
      <Preview html={html} title={t("nav.transcripts")} />
    </>
  );
}
