import type { ReactNode } from "react";
import { Logo } from "@/components/Logo";

export function AuthLayout({
  title,
  help,
  children,
  footer,
}: {
  title: string;
  help?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-gradient-to-b from-brand-50 to-surface-page px-4 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <Logo />
        </div>
        <div className="card p-6 sm:p-8">
          <h1 className="text-2xl font-bold">{title}</h1>
          {help ? <p className="mt-1 text-ink-soft">{help}</p> : null}
          <div className="mt-6">{children}</div>
        </div>
        {footer ? <div className="mt-5 text-center text-sm text-ink-soft">{footer}</div> : null}
      </div>
    </div>
  );
}
