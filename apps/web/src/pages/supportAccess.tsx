// Support access, for the school owner (PLAT-04; D71): see the EduCore team's requests, allow one
// for a number of hours, say no, or end it at once.
import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { t, isWordKey } from "@/words";
import { api, isApiError } from "@/services/api";
import { PageHeader } from "@/components/ui/page";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, EmptyState, ErrorState, Skeleton } from "@/components/ui/feedback";
import { Field, Input } from "@/components/ui/form";
import { Dialog } from "@/components/ui/dialog";
import { useToast } from "@/components/ui/toast";

export interface GrantView {
  id: string;
  schoolId: string;
  schoolName: string | null;
  requestedBy: string | null;
  reason: string;
  hours: number | null;
  status: "pending" | "active" | "expired" | "ended" | "declined";
  requestedAt: string;
  approvedBy: string | null;
  expiresAt: string | null;
}

const TONE = {
  pending: "warning",
  active: "success",
  expired: "neutral",
  ended: "neutral",
  declined: "neutral",
} as const;
export const statusWord = (s: GrantView["status"]) => {
  const k = `support.status_${s}`;
  return isWordKey(k) ? t(k) : s;
};
export const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) : "";

export function SupportAccessPage() {
  const qc = useQueryClient();
  const toast = useToast();
  const q = useQuery({
    queryKey: ["support-grants"],
    queryFn: () => api.get<{ data: GrantView[] }>("/support-grants"),
  });
  const [allowing, setAllowing] = useState<GrantView | null>(null);
  const [hours, setHours] = useState("2");
  const done = async (word: Parameters<typeof t>[0]) => {
    toast("success", t(word));
    setAllowing(null);
    await qc.invalidateQueries({ queryKey: ["support-grants"] });
  };
  const approve = useMutation({
    mutationFn: () => api.post(`/support-grants/${allowing!.id}/approve`, { hours: Number(hours) }),
    onSuccess: () => done("support.approved"),
  });
  const end = useMutation({
    mutationFn: (id: string) => api.post(`/support-grants/${id}/end`),
    onSuccess: () => done("support.ended"),
    onError: (e) => toast("danger", isApiError(e) ? e.message : t("error.INTERNAL")),
  });

  return (
    <>
      <PageHeader title={t("support.title")} help={t("support.help")} />
      {q.isLoading ? (
        <Skeleton className="h-32" />
      ) : q.error ? (
        <ErrorState error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data!.data.length ? (
        <EmptyState title={t("support.none")} />
      ) : (
        <div className="grid gap-3">
          {q.data!.data.map((g) => (
            <Card key={g.id} className="p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <p className="font-semibold">{g.reason}</p>
                  <p className="mt-1 text-sm text-ink-soft">
                    {t("support.requestedBy")}: {g.requestedBy} · {when(g.requestedAt)}
                    {g.hours ? ` · ${t("support.hours")}: ${g.hours}` : ""}
                    {g.status === "active" && g.expiresAt
                      ? ` · ${t("support.until")}: ${when(g.expiresAt)}`
                      : ""}
                  </p>
                </div>
                <Badge variant={TONE[g.status]}>{statusWord(g.status)}</Badge>
              </div>
              {g.status === "pending" || g.status === "active" ? (
                <div className="mt-3 flex flex-wrap gap-2">
                  {g.status === "pending" ? (
                    <Button
                      size="sm"
                      variant="success"
                      onClick={() => {
                        setHours(String(g.hours ?? 2));
                        setAllowing(g);
                      }}
                    >
                      {t("support.approve")}
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="danger"
                    loading={end.isPending && end.variables === g.id}
                    onClick={() => end.mutate(g.id)}
                  >
                    {g.status === "pending" ? t("support.decline") : t("support.end")}
                  </Button>
                </div>
              ) : null}
            </Card>
          ))}
        </div>
      )}

      <Dialog
        open={!!allowing}
        onOpenChange={(o) => (o ? undefined : setAllowing(null))}
        title={t("support.approve")}
        description={t("support.approveHelp")}
      >
        <div className="grid gap-4">
          <p className="text-sm">{allowing?.reason}</p>
          <Field label={t("support.hours")} required>
            {(p) => (
              <Input
                {...p}
                type="number"
                min={1}
                max={72}
                value={hours}
                onChange={(e) => setHours(e.target.value)}
              />
            )}
          </Field>
          {approve.error ? (
            <Alert tone="danger">
              {isApiError(approve.error) ? approve.error.message : t("error.INTERNAL")}
            </Alert>
          ) : null}
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setAllowing(null)}>
              {t("action.cancel")}
            </Button>
            <Button
              variant="success"
              loading={approve.isPending}
              disabled={!(Number(hours) >= 1 && Number(hours) <= 72)}
              onClick={() => approve.mutate()}
            >
              {t("support.approve")}
            </Button>
          </div>
        </div>
      </Dialog>
    </>
  );
}
