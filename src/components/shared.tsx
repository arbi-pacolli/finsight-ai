"use client";
import { createContext, useContext } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  FileSearch,
  Loader2,
  Search,
} from "lucide-react";
import type { AppData, Section, Session, Transaction } from "@/lib/types";
import { incoming, date } from "@/lib/client";
import { money } from "@/lib/utils";
import { Button } from "./ui/button";
export type AppContextValue = {
  session: Session;
  data: AppData;
  currency: string;
  setCurrency: (value: string) => void;
  navigate: (section: Section, prompt?: string) => void;
  refresh: () => Promise<void>;
  notify: (message: string, error?: boolean) => void;
  mutate: (path: string, method: string, body?: unknown) => Promise<boolean>;
  upload: (kind?: string) => void;
  transaction: (item: Transaction) => void;
  canEdit: boolean;
  busy: boolean;
};
export const AppContext = createContext<AppContextValue | null>(null);
export function useApp() {
  const app = useContext(AppContext);
  if (!app) throw new Error("Workspace unavailable");
  return app;
}
export function Badge({
  children,
  tone,
}: {
  children: React.ReactNode;
  tone?: string;
}) {
  const text = String(children).toLowerCase();
  const color =
    tone ||
    (/approved|paid|completed|processed|confirmed|low|ready|matched/.test(
      text,
    ) && !/unmatched|partial/.test(text)
      ? "green"
      : /high|failed|overdue|critical/.test(text)
        ? "red"
        : /review|pending|medium|potential|partial|new/.test(text)
          ? "amber"
          : "blue");
  return (
    <span className={`badge badge-${color}`}>
      <span />
      {children}
    </span>
  );
}
export function Empty({
  title = "Nothing here yet",
  description = "Upload a document to start bringing your finances into focus.",
  action,
}: {
  title?: string;
  description?: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="empty">
      <div className="empty-icon">
        <FileSearch size={25} />
      </div>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}
export function Loading({
  label = "Bringing everything into focus…",
}: {
  label?: string;
}) {
  return (
    <div className="empty">
      <Loader2 className="spin" size={26} />
      <p>{label}</p>
    </div>
  );
}
export function PageHeading({
  title,
  description,
  actions,
  eyebrow,
}: {
  title: string;
  description: string;
  actions?: React.ReactNode;
  eyebrow?: string;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      <div className="heading-actions">{actions}</div>
    </div>
  );
}
export function SearchInput({
  value,
  onChange,
  placeholder = "Search records…",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
}) {
  return (
    <div className="search-input">
      <Search size={16} />
      <input
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
    </div>
  );
}
export function TransactionsTable({
  transactions,
  compact = false,
}: {
  transactions: Transaction[];
  compact?: boolean;
}) {
  const app = useApp();
  if (!transactions.length)
    return (
      <Empty
        title="No transactions found"
        description="Try adjusting your filters or import a bank statement."
      />
    );
  return (
    <div className="table-scroll">
      <table>
        <thead>
          <tr>
            <th>Transaction</th>
            {!compact && <th>Reference</th>}
            <th>Date</th>
            <th>Category</th>
            <th>Status</th>
            <th className="text-right">Amount</th>
            <th />
          </tr>
        </thead>
        <tbody>
          {transactions.map((item) => (
            <tr
              key={item.id}
              onClick={() => app.transaction(item)}
              tabIndex={0}
              role="button"
              aria-label={`View ${incoming(item.direction) ? item.sender : item.recipient} transaction`}
              onKeyDown={(event) => {
                if (event.key === "Enter") app.transaction(item);
              }}
            >
              <td>
                <div className="transaction-name">
                  <span
                    className={`transaction-icon ${incoming(item.direction) ? "in" : "out"}`}
                  >
                    {incoming(item.direction) ? (
                      <ArrowDownLeft size={17} />
                    ) : (
                      <ArrowUpRight size={17} />
                    )}
                  </span>
                  <div>
                    <strong>
                      {incoming(item.direction) ? item.sender : item.recipient}
                    </strong>
                    <small>{item.description}</small>
                  </div>
                </div>
              </td>
              {!compact && (
                <td className="mono">{item.reference || item.externalId}</td>
              )}
              <td className="nowrap muted">{date(item.date)}</td>
              <td>
                <span className="category-pill">{item.category}</span>
              </td>
              <td>
                <Badge>{item.status}</Badge>
              </td>
              <td
                className={`text-right nowrap amount ${incoming(item.direction) ? "positive" : ""}`}
              >
                {incoming(item.direction) ? "+" : "−"}
                {money(item.amount, item.currency)}
              </td>
              <td>
                <ArrowUpRight size={15} className="muted" />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
export function ExportMenu({
  type,
  options = {},
}: {
  type: string;
  options?: Record<string, string>;
}) {
  const app = useApp();
  return (
    <select
      className="select"
      aria-label="Export format"
      value=""
      onChange={async (event) => {
        const format = event.target.value;
        if (!format) return;
        try {
          const { download, exportUrl } = await import("@/lib/client");
          await download(
            exportUrl(type, format, { currency: app.currency, ...options }),
          );
          app.notify("Export downloaded.");
        } catch (error) {
          app.notify((error as Error).message, true);
        }
      }}
    >
      <option value="" disabled>
        ↓ Export
      </option>
      <option value="csv">CSV spreadsheet</option>
      <option value="xlsx">Excel workbook</option>
      <option value="pdf">PDF document</option>
    </select>
  );
}
export function Pagination({
  page,
  setPage,
  total,
  size = 10,
}: {
  page: number;
  setPage: (page: number) => void;
  total: number;
  size?: number;
}) {
  const pages = Math.max(1, Math.ceil(total / size));
  return (
    <div className="pagination">
      <span>
        Showing {total ? (page - 1) * size + 1 : 0}–
        {Math.min(page * size, total)} of {total} records
      </span>
      <div>
        <Button
          variant="secondary"
          size="sm"
          disabled={page <= 1}
          onClick={() => setPage(page - 1)}
        >
          Previous
        </Button>
        <span>
          {page} / {pages}
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={page >= pages}
          onClick={() => setPage(page + 1)}
        >
          Next
        </Button>
      </div>
    </div>
  );
}
