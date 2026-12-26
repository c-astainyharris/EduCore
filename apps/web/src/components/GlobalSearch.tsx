// Top-bar search (16.1): one box finds students (name, admission number, parent phone)
// and staff. Each group only appears for people allowed to see it; the server still
// decides what a search returns (teachers see their own sections).
import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { Search } from "lucide-react";
import { api } from "@/services/api";
import { useSession } from "@/services/session";
import { t } from "@/words";
import { cn } from "@/components/ui/cn";

interface StudentHit {
  id: string;
  admissionNumber: string;
  firstName: string;
  lastName: string;
  classLabel: string | null;
}

interface StaffHit {
  membershipId: string;
  name: string;
  roles: string[];
}

interface FeeHit {
  invoiceId: string;
  invoiceNumber: string;
  studentName: string;
  admissionNumber: string;
  balanceMinor: number;
  currency: string;
}

interface SearchResult {
  students: StudentHit[];
  staff: StaffHit[];
  fees: FeeHit[];
}

function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const id = setTimeout(() => setV(value), ms);
    return () => clearTimeout(id);
  }, [value, ms]);
  return v;
}

export function GlobalSearch() {
  const { can } = useSession();
  const navigate = useNavigate();
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const dq = useDebounced(q.trim());
  const enabled = dq.length >= 2 && (can("student.read") || can("user.manage") || can("finance.read"));
  const results = useQuery({
    queryKey: ["global-search", dq],
    queryFn: () => api.get<SearchResult>(`/search?q=${encodeURIComponent(dq)}`),
    enabled,
  });
  if (!can("student.read") && !can("user.manage") && !can("finance.read")) return null;

  const students = results.data?.students ?? [];
  const staff = results.data?.staff ?? [];
  const fees = results.data?.fees ?? [];
  const goAll = () => {
    setOpen(false);
    if (can("student.read")) navigate(dq ? `/students?q=${encodeURIComponent(dq)}` : "/students");
    else if (can("finance.read")) navigate(dq ? `/fees?q=${encodeURIComponent(dq)}` : "/fees");
    else navigate(dq ? `/staff?q=${encodeURIComponent(dq)}` : "/staff");
  };
  const pick = (path: string) => {
    setOpen(false);
    setQ("");
    navigate(path);
  };
  const empty = results.isSuccess && students.length === 0 && staff.length === 0 && fees.length === 0;

  return (
    <div ref={box} className="relative hidden w-64 md:block lg:w-80">
      <Search
        className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-faint"
        aria-hidden
      />
      <input
        type="search"
        value={q}
        onChange={(e) => {
          setQ(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
        onKeyDown={(e) => {
          if (e.key === "Enter") goAll();
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder={t("app.search")}
        aria-label={t("app.search")}
        className="input h-10 w-full rounded-full py-0 pl-9 pr-3 text-sm"
      />
      {open && enabled ? (
        <div className="absolute right-0 top-11 z-50 w-full min-w-80 overflow-hidden rounded-lg border border-surface-line bg-white shadow-pop">
          {results.isLoading ? (
            <p className="px-4 py-3 text-sm text-ink-soft">{t("app.loading")}</p>
          ) : empty ? (
            <p className="px-4 py-3 text-sm text-ink-soft">{t("empty.searchNoMatch")}</p>
          ) : (
            <>
              {can("student.read") && students.length > 0 ? (
                <div>
                  <p className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">
                    {t("app.searchStudentsGroup")}
                  </p>
                  <ul>
                    {students.map((s) => (
                      <li key={s.id}>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-surface-muted"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => pick(`/students/${s.id}`)}
                        >
                          <span className="font-medium">
                            {[s.firstName, s.lastName].filter(Boolean).join(" ")}
                          </span>
                          <span className="shrink-0 text-xs text-ink-soft">
                            {[s.admissionNumber, s.classLabel].filter(Boolean).join(" · ")}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {staff.length > 0 ? (
                <div>
                  <p className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">
                    {t("app.searchStaffGroup")}
                  </p>
                  <ul>
                    {staff.map((s) => (
                      <li key={s.membershipId}>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-surface-muted"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => pick(`/staff?q=${encodeURIComponent(dq)}`)}
                        >
                          <span className="font-medium">{s.name}</span>
                          <span className="shrink-0 text-xs text-ink-soft">
                            {s.roles.slice(0, 2).join(", ")}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {can("finance.read") && fees.length > 0 ? (
                <div>
                  <p className="px-4 pb-1 pt-3 text-xs font-semibold uppercase tracking-wide text-ink-faint">
                    {t("app.searchFeesGroup")}
                  </p>
                  <ul>
                    {fees.map((f) => (
                      <li key={f.invoiceId}>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left text-sm hover:bg-surface-muted"
                          onMouseDown={(e) => e.preventDefault()}
                          onClick={() => pick(`/fees/invoices/${f.invoiceId}`)}
                        >
                          <div className="flex flex-col">
                            <span className="font-medium">{f.invoiceNumber}</span>
                            <span className="text-xs text-ink-soft">{f.studentName}</span>
                          </div>
                          <span className="shrink-0 text-xs text-ink-soft">
                            {f.currency === "LRD" ? "L$" : "$"}{(f.balanceMinor / 100).toFixed(2)}
                          </span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </>
          )}
          <button
            type="button"
            className={cn(
              "block w-full border-t border-surface-line px-4 py-2.5 text-left text-sm font-semibold text-action",
              "hover:bg-surface-muted",
            )}
            onMouseDown={(e) => e.preventDefault()}
            onClick={goAll}
          >
            {t("app.searchAllResults")}
          </button>
        </div>
      ) : null}
    </div>
  );
}
