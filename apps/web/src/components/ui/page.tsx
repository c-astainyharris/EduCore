import type { ReactNode } from "react";
import { Construction } from "lucide-react";
import { t } from "@/words";
import { Card } from "./card";
import { EmptyState } from "./feedback";

/** Every page: a clear heading, a short explanation and one obvious main action. */
export function PageHeader({
  title,
  help,
  action,
  back,
}: {
  title: ReactNode;
  help?: ReactNode;
  action?: ReactNode;
  back?: ReactNode;
}) {
  return (
    <div className="mb-6">
      {back}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight sm:text-[28px]">{title}</h1>
          {help ? <p className="mt-1 max-w-2xl text-ink-soft">{help}</p> : null}
        </div>
        {action ? <div className="flex shrink-0 gap-2">{action}</div> : null}
      </div>
    </div>
  );
}

/** Honest placeholder for parts that are still being built (scaffold; see roadmap). */
export function NotReady({ requirementIds }: { requirementIds?: string }) {
  return (
    <Card>
      <EmptyState icon={<Construction className="h-6 w-6" aria-hidden />} title={t("help.notReady")} />
      {requirementIds ? <p className="pb-6 text-center text-xs text-ink-faint">{requirementIds}</p> : null}
    </Card>
  );
}
