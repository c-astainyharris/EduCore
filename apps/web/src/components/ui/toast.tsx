import { createContext, useCallback, useContext, useState, type ReactNode } from "react";
import { CheckCircle2, XCircle } from "lucide-react";
import { t } from "@/words";
import { cn } from "./cn";

type Toast = { id: number; tone: "success" | "danger"; text: string };
const Ctx = createContext<(tone: Toast["tone"], text: string) => void>(() => undefined);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<Toast[]>([]);
  const push = useCallback((tone: Toast["tone"], text: string) => {
    const id = Date.now() + Math.random();
    setItems((x) => [...x, { id, tone, text }]);
    setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4500);
  }, []);
  return (
    <Ctx.Provider value={push}>
      {children}
      <div
        aria-live="polite"
        className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4 sm:bottom-6 sm:items-end sm:pr-6"
      >
        {items.map((i) => (
          <div
            key={i.id}
            className={cn(
              "pointer-events-auto flex w-full max-w-sm items-center gap-2 rounded-lg px-4 py-3 text-sm font-medium shadow-pop",
              i.tone === "success" ? "bg-success text-white" : "bg-danger text-white",
            )}
          >
            {i.tone === "success" ? (
              <CheckCircle2 className="h-5 w-5" aria-hidden />
            ) : (
              <XCircle className="h-5 w-5" aria-hidden />
            )}
            <span className="flex-1">{i.text}</span>
            <button
              className="text-white/80 hover:text-white"
              onClick={() => setItems((x) => x.filter((y) => y.id !== i.id))}
              aria-label={t("action.close")}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </Ctx.Provider>
  );
}

export const useToast = () => useContext(Ctx);
