// "Download PDF": asks the API for a 5-minute link after its permission check, then downloads the
// kept PDF (D67). While the worker is still making it, a short note says to try again.
import { useMutation } from "@tanstack/react-query";
import { FileDown } from "lucide-react";
import { t } from "@/words";
import { api, isApiError } from "@/services/api";
import { Button } from "@/components/ui/button";
import { useToast } from "@/components/ui/toast";

type LinkAnswer =
  { ready: true; url: string; expiresAt: string; filename: string } | { ready: false; message: string };

export function PdfDownloadButton({ path, size = "sm" }: { path: string; size?: "sm" | "md" }) {
  const toast = useToast();
  const get = useMutation({
    mutationFn: () => api.get<LinkAnswer>(path),
    // The file is sent as an attachment, so the page stays where it is.
    onSuccess: (a) => (a.ready ? window.location.assign(a.url) : toast("danger", a.message)),
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });
  return (
    <Button
      size={size}
      variant="ghost"
      icon={<FileDown className="h-4 w-4" aria-hidden />}
      loading={get.isPending}
      onClick={() => get.mutate()}
    >
      {t("action.downloadPdf")}
    </Button>
  );
}
