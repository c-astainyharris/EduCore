import type { ReactNode } from "react";
import { cn } from "./cn";

export interface Column<T> {
  key: string;
  header: ReactNode;
  cell: (row: T) => ReactNode;
  className?: string;
  /** Hide on the phone card view (it is shown in the card title instead). */
  hideOnMobile?: boolean;
}

/** A table on wide screens and a list of cards on phones (16.2: usable at 360 px). */
export function DataTable<T>({
  rows,
  columns,
  rowKey,
  onRowClick,
  mobileTitle,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (r: T) => string;
  onRowClick?: (r: T) => void;
  mobileTitle?: (r: T) => ReactNode;
}) {
  return (
    <>
      <div className="hidden overflow-x-auto md:block">
        <table className="w-full text-sm">
          <thead className="table-head">
            <tr>
              {columns.map((c) => (
                <th key={c.key} scope="col" className={cn("px-4 py-3", c.className)}>
                  {c.header}
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="divide-y divide-surface-line">
            {rows.map((r) => (
              <tr
                key={rowKey(r)}
                className={cn("bg-white", onRowClick && "cursor-pointer hover:bg-surface-muted/60")}
                onClick={onRowClick ? () => onRowClick(r) : undefined}
                onKeyDown={onRowClick ? (e) => (e.key === "Enter" ? onRowClick(r) : undefined) : undefined}
                tabIndex={onRowClick ? 0 : undefined}
              >
                {columns.map((c) => (
                  <td key={c.key} className={cn("px-4 py-3 align-middle", c.className)}>
                    {c.cell(r)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ul className="divide-y divide-surface-line md:hidden">
        {rows.map((r) => (
          <li key={rowKey(r)}>
            <button
              type="button"
              disabled={!onRowClick}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              className="block w-full px-4 py-3 text-left disabled:cursor-default"
            >
              {mobileTitle ? <div className="font-semibold">{mobileTitle(r)}</div> : null}
              <dl className="mt-1 grid grid-cols-2 gap-x-3 gap-y-1 text-sm">
                {columns
                  .filter((c) => !c.hideOnMobile)
                  .map((c) => (
                    <div key={c.key} className="contents">
                      <dt className="text-ink-soft">{c.header}</dt>
                      <dd className="text-right">{c.cell(r)}</dd>
                    </div>
                  ))}
              </dl>
            </button>
          </li>
        ))}
      </ul>
    </>
  );
}
