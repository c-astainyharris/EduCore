import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";
import { LoginBrand } from "@/components/LoginBrand";
import { Spinner } from "@/components/ui/feedback";
import { useSite } from "@/hooks/useSite";
import { t } from "@/words";

function Card({ title, help, children }: { title: string; help?: string; children?: ReactNode }) {
  return (
    <div className="card p-6 sm:p-8">
      <h1 className="text-2xl font-bold">{title}</h1>
      {help ? <p className="mt-1 text-ink-soft">{help}</p> : null}
      {children ? <div className="mt-6">{children}</div> : null}
    </div>
  );
}

function Plain({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-brand-50 to-surface-page px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <Logo />
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Every sign-in page. On the platform address: the EduCore card. On a school's address (D72): the
 * school's approved layout. An unknown address or a paused school shows a plain message, no form.
 */
export function AuthLayout({
  title,
  help,
  children,
  footer,
  schoolTitle,
}: {
  title: string;
  help?: string;
  children: ReactNode;
  footer?: ReactNode;
  /** Title to use on a school's address instead of `title` (for example "Sign in to <school>"). */
  schoolTitle?: (school: string) => string;
}) {
  const site = useSite();
  const footerBlock = footer ? <div className="mt-5 text-center text-sm text-ink-soft">{footer}</div> : null;

  if (site.isPending)
    return (
      <Plain>
        <Spinner />
      </Plain>
    );
  const info = site.data;
  if (info?.kind === "unknown")
    return (
      <Plain>
        <Card title={t("site.unknownTitle")} help={t("site.unknownHelp")} />
      </Plain>
    );
  if (info?.kind === "suspended")
    return (
      <Plain>
        <Card title={t("site.suspendedTitle")} help={t("site.suspendedHelp")} />
      </Plain>
    );
  if (info?.kind === "school") {
    return (
      <LoginBrand brand={info.school}>
        <Card title={schoolTitle ? schoolTitle(info.school.name) : title} help={help}>
          {children}
        </Card>
        {footerBlock}
      </LoginBrand>
    );
  }
  // The platform address, or the lookup failed (offline): the usual EduCore page.
  return (
    <Plain>
      <Card title={title} help={help}>
        {children}
      </Card>
      {footerBlock}
    </Plain>
  );
}
