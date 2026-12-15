import { Component, type ReactNode } from "react";
import { t } from "@/words";
import { Button } from "@/components/ui/button";

export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div
        role="alert"
        className="flex min-h-[60vh] flex-col items-center justify-center gap-4 px-4 text-center"
      >
        <h1 className="text-2xl font-bold">{t("error.INTERNAL")}</h1>
        <p className="max-w-md text-ink-soft">{t("app.crashHelp")}</p>
        <Button onClick={() => window.location.reload()}>{t("action.tryAgain")}</Button>
      </div>
    );
  }
}
