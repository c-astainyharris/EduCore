// Spreadsheet import of students and parents (9.5, STU-15..17; D65): download the template, upload
// the filled file, look at the checked rows, then add the good ones. Nothing is saved before that.
import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Download, FileSpreadsheet, Upload } from "lucide-react";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { PageHeader } from "@/components/ui/page";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Alert } from "@/components/ui/feedback";
import { Badge } from "@/components/ui/badge";
import { useToast } from "@/components/ui/toast";
import { downloadFrom } from "./attendanceReports";

const MAX_BYTES = 5 * 1024 * 1024;

export interface ImportView {
  id: string;
  status: "checked" | "importing" | "done";
  fileName: string;
  counts: { rows: number; new: number; matched: number; error: number; written: number };
  errors: { row: number; column: string; message: string }[];
}

const errorText = (e: unknown) =>
  isApiError(e) ? (Object.values(e.fields ?? {})[0] ?? e.message) : t("error.INTERNAL");

/** The file as base64, without the "data:...;base64," prefix. */
function readBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).split(",")[1] ?? "");
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function Count({
  label,
  value,
  tone,
}: {
  label: string;
  value: number;
  tone: "info" | "neutral" | "danger" | "success";
}) {
  return (
    <div className="rounded-lg border border-surface-line bg-white p-3">
      <p className="text-sm text-ink-soft">{label}</p>
      <p className="mt-1 text-2xl font-semibold tabular-nums">
        <Badge variant={tone}>{value}</Badge>
      </p>
    </div>
  );
}

export function ImportStudentsPage() {
  const toast = useToast();
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [view, setView] = useState<ImportView | null>(null);
  const [problem, setProblem] = useState<string | null>(null);

  const upload = useMutation({
    mutationFn: async (file: File) => {
      if (file.size > MAX_BYTES) throw new Error("too-big");
      const contentBase64 = await readBase64(file);
      return api.post<ImportView>("/imports", { fileName: file.name, contentBase64 });
    },
    onMutate: () => {
      setProblem(null);
      setView(null);
    },
    onSuccess: (v) => setView(v),
    onError: (e) =>
      setProblem(e instanceof Error && e.message === "too-big" ? t("error.IMPORT_TOO_LARGE") : errorText(e)),
  });

  // Each call writes one batch; keep calling until the import says it is done (D65).
  const confirm = useMutation({
    mutationFn: async (id: string) => {
      let v = await api.post<ImportView>(`/imports/${id}/confirm`);
      setView(v);
      while (v.status !== "done") {
        v = await api.post<ImportView>(`/imports/${id}/confirm`);
        setView(v);
      }
      return v;
    },
    onSuccess: (v) => {
      void qc.invalidateQueries({ queryKey: ["students"] });
      toast("success", t("import.added", { n: v.counts.written }));
    },
    onError: (e) => toast("danger", errorText(e)),
  });

  const get = async (url: string, name: string) => {
    try {
      await downloadFrom(url, name);
    } catch {
      toast("danger", t("error.network"));
    }
  };

  const c = view?.counts;
  return (
    <>
      <PageHeader
        title={t("import.title")}
        help={t("import.help")}
        back={
          <Link to="/students" className="text-action hover:underline">
            {t("nav.students")}
          </Link>
        }
      />
      <div className="grid gap-4">
        <Card>
          <CardHeader title={t("import.step1")} />
          <CardBody>
            <p className="mb-3 text-sm text-ink-soft">{t("import.step1Help")}</p>
            <Button
              variant="secondary"
              icon={<Download className="h-4 w-4" aria-hidden />}
              onClick={() => void get("/api/v1/imports/template", "EduCore student import template.xlsx")}
            >
              {t("import.template")}
            </Button>
          </CardBody>
        </Card>

        <Card>
          <CardHeader title={t("import.step2")} />
          <CardBody>
            <p className="mb-3 text-sm text-ink-soft">{t("import.step2Help")}</p>
            <input
              ref={input}
              type="file"
              accept=".xlsx,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              aria-label={t("import.chooseFile")}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) upload.mutate(f);
                e.target.value = "";
              }}
            />
            <Button
              icon={<Upload className="h-4 w-4" aria-hidden />}
              loading={upload.isPending}
              onClick={() => input.current?.click()}
            >
              {t("import.chooseFile")}
            </Button>
            {problem ? (
              <div className="mt-3">
                <Alert tone="danger">{problem}</Alert>
              </div>
            ) : null}
          </CardBody>
        </Card>

        {view && c ? (
          <Card>
            <CardHeader title={t("import.step3")} />
            <CardBody>
              <p className="mb-3 flex items-center gap-2 text-sm text-ink-soft">
                <FileSpreadsheet className="h-4 w-4" aria-hidden />
                {view.fileName}
              </p>
              <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
                <Count label={t("import.rows")} value={c.rows} tone="neutral" />
                <Count label={t("import.new")} value={c.new} tone="info" />
                <Count label={t("import.matched")} value={c.matched} tone="neutral" />
                <Count label={t("import.problems")} value={c.error} tone={c.error ? "danger" : "success"} />
              </div>
              <p className="mt-3 text-sm text-ink-soft">{t("import.matchedHelp")}</p>

              {view.errors.length ? (
                <div className="mt-4">
                  <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                    <h3 className="font-semibold">{t("import.problemRows")}</h3>
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<Download className="h-4 w-4" aria-hidden />}
                      onClick={() =>
                        void get(`/api/v1/imports/${view.id}/errors?format=xlsx`, "Rows to fix.xlsx")
                      }
                    >
                      {t("import.downloadProblems")}
                    </Button>
                  </div>
                  <div className="max-h-96 overflow-auto rounded-lg border border-surface-line">
                    <table className="min-w-full text-sm">
                      <thead className="table-head sticky top-0">
                        <tr>
                          <th scope="col" className="px-3 py-2 text-left">
                            {t("import.row")}
                          </th>
                          <th scope="col" className="px-3 py-2 text-left">
                            {t("import.column")}
                          </th>
                          <th scope="col" className="px-3 py-2 text-left">
                            {t("import.problem")}
                          </th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-surface-line">
                        {view.errors.map((e, i) => (
                          <tr key={`${e.row}-${i}`} className="bg-white">
                            <td className="px-3 py-2 tabular-nums">{e.row}</td>
                            <td className="px-3 py-2">{e.column}</td>
                            <td className="px-3 py-2">{e.message}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              ) : null}

              <div className="mt-4">
                {view.status === "done" ? (
                  <Alert tone="success" title={t("import.done")}>
                    {t("import.doneHelp", { n: c.written })}
                  </Alert>
                ) : c.new ? (
                  <>
                    <Button
                      variant="success"
                      loading={confirm.isPending}
                      onClick={() => confirm.mutate(view.id)}
                    >
                      {t("import.confirm", { n: c.new })}
                    </Button>
                    {confirm.isPending ? (
                      <p className="mt-2 text-sm text-ink-soft" role="status">
                        {t("import.progress", { n: c.written, total: c.new + c.written })}
                      </p>
                    ) : null}
                  </>
                ) : (
                  <Alert tone="info">{t("import.nothingNew")}</Alert>
                )}
              </div>
            </CardBody>
          </Card>
        ) : null}
      </div>
    </>
  );
}
