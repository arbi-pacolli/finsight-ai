"use client";
import { useMemo, useState } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronDown,
  Download,
  FileText,
  Landmark,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  Upload,
} from "lucide-react";
import type { Invoice, InvoiceItem, Statement, Transaction } from "@/lib/types";
import { api, date, incoming, percent } from "@/lib/client";
import { decimals, money, toMinor } from "@/lib/utils";
import {
  Badge,
  Empty,
  ExportMenu,
  PageHeading,
  Pagination,
  SearchInput,
  TransactionsTable,
  useApp,
} from "./shared";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog } from "./ui/dialog";
import { Input } from "./ui/input";
export function Transactions() {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [direction, setDirection] = useState("all");
  const [category, setCategory] = useState("all");
  const [status, setStatus] = useState("all");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [minAmount, setMinAmount] = useState("");
  const [maxAmount, setMaxAmount] = useState("");
  const [sort, setSort] = useState("newest");
  const [page, setPage] = useState(1);
  const [filters, setFilters] = useState(false);
  const records = useMemo(
    () =>
      app.data.transactions
        .filter(
          (item) =>
            item.currency === app.currency &&
            `${item.sender} ${item.recipient} ${item.description} ${item.reference} ${item.externalId}`
              .toLowerCase()
              .includes(query.toLowerCase()) &&
            (direction === "all" ||
              (direction === "incoming") === incoming(item.direction)) &&
            (category === "all" || category === item.category) &&
            (status === "all" || status === item.status) &&
            (!minAmount ||
              item.amount >=
                Math.round(Number(minAmount) * 10 ** decimals(app.currency))) &&
            (!maxAmount ||
              item.amount <=
                Math.round(Number(maxAmount) * 10 ** decimals(app.currency))) &&
            (!start || item.date.slice(0, 10) >= start) &&
            (!end || item.date.slice(0, 10) <= end),
        )
        .sort((a, b) =>
          sort === "largest"
            ? b.amount - a.amount
            : sort === "smallest"
              ? a.amount - b.amount
              : sort === "oldest"
                ? a.date.localeCompare(b.date)
                : b.date.localeCompare(a.date),
        ),
    [
      app.data.transactions,
      app.currency,
      query,
      direction,
      category,
      status,
      start,
      end,
      minAmount,
      maxAmount,
      sort,
    ],
  );
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(records.length / 10)),
  );
  return (
    <>
      <PageHeading
        eyebrow="EVERY MOVEMENT, IN CONTEXT"
        title="Transactions"
        description="Follow the money. Understand the story behind every payment."
        actions={
          <>
            <ExportMenu
              type="transactions"
              options={{
                q: query,
                start,
                end,
                direction,
                category,
                status,
                sort,
                minAmount,
                maxAmount,
              }}
            />
            <Button
              onClick={() => app.upload("statement")}
              disabled={!app.canEdit}
            >
              <Plus size={16} /> Import transactions
            </Button>
          </>
        }
      />
      <div className="mini-stats">
        <Card>
          <span>Incoming · {app.currency}</span>
          <strong className="positive">
            {money(
              records
                .filter((item) => incoming(item.direction))
                .reduce((sum, item) => sum + item.amount, 0),
              app.currency,
            )}
          </strong>
        </Card>
        <Card>
          <span>Outgoing · {app.currency}</span>
          <strong>
            {money(
              records
                .filter((item) => !incoming(item.direction))
                .reduce((sum, item) => sum + item.amount, 0),
              app.currency,
            )}
          </strong>
        </Card>
        <Card>
          <span>Filtered transactions</span>
          <strong>
            {records.length}
            <small>of {app.data.transactions.length} across currencies</small>
          </strong>
        </Card>
      </div>
      <Card>
        <div className="table-toolbar">
          <div className="tabs">
            {[
              ["all", "All transactions"],
              ["incoming", "Incoming"],
              ["outgoing", "Outgoing"],
            ].map(([value, label]) => (
              <button
                key={value}
                className={direction === value ? "active" : ""}
                onClick={() => {
                  setDirection(value);
                  setPage(1);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="toolbar-actions">
            <SearchInput
              value={query}
              onChange={(value) => {
                setQuery(value);
                setPage(1);
              }}
              placeholder="Search transactions…"
            />
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setFilters(!filters)}
            >
              <SlidersHorizontal size={14} /> Filters
            </Button>
          </div>
        </div>
        {filters && (
          <div className="filter-row">
            <label>
              Category
              <select
                className="select"
                value={category}
                onChange={(event) => setCategory(event.target.value)}
              >
                <option value="all">All categories</option>
                {Array.from(
                  new Set(app.data.transactions.map((item) => item.category)),
                ).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Status
              <select
                className="select"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="all">All statuses</option>
                {Array.from(
                  new Set(app.data.transactions.map((item) => item.status)),
                ).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              From
              <Input
                type="date"
                value={start}
                onChange={(event) => setStart(event.target.value)}
              />
            </label>
            <label>
              To
              <Input
                type="date"
                value={end}
                onChange={(event) => setEnd(event.target.value)}
              />
            </label>
            <label>
              Currency
              <select
                className="select"
                value={app.currency}
                onChange={(event) => app.setCurrency(event.target.value)}
              >
                {Array.from(
                  new Set([app.currency, ...app.data.overview.currencies]),
                ).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <label>
              Minimum amount ({app.currency})
              <Input
                type="number"
                min="0"
                step={1 / 10 ** decimals(app.currency)}
                value={minAmount}
                onChange={(event) => setMinAmount(event.target.value)}
                placeholder="No minimum"
              />
            </label>
            <label>
              Maximum amount ({app.currency})
              <Input
                type="number"
                min="0"
                step={1 / 10 ** decimals(app.currency)}
                value={maxAmount}
                onChange={(event) => setMaxAmount(event.target.value)}
                placeholder="No maximum"
              />
            </label>
          </div>
        )}
        <div className="table-meta">
          <span>
            {records.length} transactions{" "}
            <span className="muted">· {app.currency}</span>
          </span>
          <select
            className="select select-small"
            value={sort}
            aria-label="Sort transactions"
            onChange={(event) => setSort(event.target.value)}
          >
            <option value="newest">Newest first</option>
            <option value="oldest">Oldest first</option>
            <option value="largest">Largest amount</option>
            <option value="smallest">Smallest amount</option>
          </select>
        </div>
        <TransactionsTable
          transactions={records.slice((currentPage - 1) * 10, currentPage * 10)}
        />
        <Pagination
          page={currentPage}
          setPage={setPage}
          total={records.length}
        />
      </Card>
    </>
  );
}
export function TransactionDetail({
  item,
  close,
}: {
  item: Transaction | null;
  close: () => void;
}) {
  const app = useApp();
  const [category, setCategory] = useState("");
  if (!item) return null;
  return (
    <Dialog
      open={!!item}
      onOpenChange={(open) => !open && close()}
      title="Transaction details"
      description={item.externalId}
    >
      <div className="detail-amount">
        <span
          className={`transaction-icon ${incoming(item.direction) ? "in" : "out"}`}
        >
          {incoming(item.direction) ? <ArrowDownLeft /> : <ArrowUpRight />}
        </span>
        <strong className={incoming(item.direction) ? "positive" : ""}>
          {incoming(item.direction) ? "+" : "−"}
          {money(item.amount, item.currency)}
        </strong>
        <Badge>{item.status}</Badge>
      </div>
      <dl className="detail-grid">
        {[
          ["From", item.sender],
          ["To", item.recipient],
          ["Date", date(item.date)],
          ["Currency", item.currency],
          ["Reference", item.reference || "—"],
          ["Payment method", item.paymentMethod],
          ["Description", item.description],
        ].map(([label, value]) => (
          <div key={label}>
            <dt>{label}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
      <form
        className="inline-form"
        onSubmit={async (event) => {
          event.preventDefault();
          if (
            await app.mutate(`/api/transactions/${item.id}`, "PATCH", {
              category: category || item.category,
            })
          ) {
            close();
          }
        }}
      >
        <label>
          Category
          <Input
            key={item.id}
            defaultValue={item.category}
            onChange={(event) => setCategory(event.target.value)}
            required
          />
        </label>
        <Button type="submit" disabled={app.busy || !app.canEdit}>
          Save category
        </Button>
      </form>
      <div className="detail-section">
        <h3>Linked invoices</h3>
        {item.matches?.length ? (
          item.matches.map((match) => (
            <div className="detail-row" key={match.id}>
              <span>{match.invoice?.number || match.invoiceId}</span>
              <Badge>{match.status}</Badge>
            </div>
          ))
        ) : (
          <p className="muted">No reconciliation matches yet.</p>
        )}
        <button
          className="text-button"
          onClick={() => {
            close();
            app.navigate("reconciliation");
          }}
        >
          Open reconciliation <ArrowRight size={14} />
        </button>
      </div>
      {item.findings?.length > 0 && (
        <div className="detail-section">
          <h3>Analysis history</h3>
          {item.findings.map((finding) => (
            <button
              key={finding.id}
              className="related-record"
              onClick={() => {
                close();
                app.navigate("risk", finding.id);
              }}
            >
              <span>
                <strong>{finding.category}</strong>
                <small>{finding.explanation}</small>
                <small>
                  {date(finding.createdAt)} · {finding.status}
                </small>
              </span>
              <Badge>{finding.priority}</Badge>
            </button>
          ))}
        </div>
      )}
      <div className="detail-section">
        <h3>Related transactions</h3>
        <p className="settings-note">
          Other payments sharing the recipient or reference, in {item.currency}.
        </p>
        {item.related?.length ? (
          item.related.map((related) => (
            <button
              key={related.id}
              className="related-record"
              onClick={() => app.transaction(related)}
            >
              <span>
                <strong>
                  {incoming(related.direction)
                    ? related.sender
                    : related.recipient}
                </strong>
                <small>
                  {date(related.date)} ·{" "}
                  {related.reference || related.description}
                </small>
              </span>
              <strong>{money(related.amount, related.currency)}</strong>
              <ArrowRight size={13} />
            </button>
          ))
        ) : (
          <p className="muted">No related transactions found.</p>
        )}
      </div>
      <div className="detail-section">
        <h3>Activity history</h3>
        {item.audit?.length ? (
          <div className="audit-list">
            {item.audit.map((event) => (
              <div key={event.id}>
                <span className="audit-dot" />
                <div>
                  <strong>{event.action.replace(/[._]/g, " ")}</strong>
                  <span>{event.entityType}</span>
                </div>
                <time>{date(event.createdAt)}</time>
              </div>
            ))}
          </div>
        ) : (
          <p className="muted">No changes recorded for this transaction.</p>
        )}
      </div>
      {item.documentId && (
        <a
          href={`/api/documents/${item.documentId}/file?download=1`}
          className="button button-secondary"
        >
          <Download size={15} /> Download source document
        </a>
      )}
    </Dialog>
  );
}
export function Invoices() {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState("all");
  const [selected, setSelected] = useState<Invoice | null>(
    () =>
      app.data.invoices.find(
        (item) =>
          item.id === new URLSearchParams(window.location.search).get("record"),
      ) || null,
  );
  const [page, setPage] = useState(1);
  const records = app.data.invoices.filter(
    (item) =>
      `${item.number} ${item.supplier} ${item.customer}`
        .toLowerCase()
        .includes(query.toLowerCase()) &&
      (status === "all" || item.status === status),
  );
  const currentPage = Math.min(
    page,
    Math.max(1, Math.ceil(records.length / 10)),
  );
  return (
    <>
      <PageHeading
        eyebrow="LESS PAPERWORK. MORE PERSPECTIVE."
        title="Invoices"
        description="Upload, review, and connect your invoices to the payments behind them."
        actions={
          <>
            <ExportMenu
              type="invoices"
              options={{ q: query, status, currency: "" }}
            />
            <Button
              disabled={!app.canEdit}
              onClick={() => app.upload("invoice")}
            >
              <Upload size={16} /> Upload invoice
            </Button>
          </>
        }
      />
      <div className="mini-stats">
        <Card>
          <span>Total invoice value · {app.currency}</span>
          <strong>{money(app.data.overview.invoiceValue, app.currency)}</strong>
        </Card>
        <Card>
          <span>Awaiting payment · {app.currency}</span>
          <strong>
            {money(app.data.overview.outstandingValue, app.currency)}
          </strong>
        </Card>
        <Card>
          <span>Ready for review</span>
          <strong>
            {
              app.data.invoices.filter(
                (item) => item.status === "Pending Review",
              ).length
            }
            <small>invoices need your attention</small>
          </strong>
        </Card>
      </div>
      <Card>
        <div className="table-toolbar">
          <SearchInput
            value={query}
            onChange={(value) => {
              setQuery(value);
              setPage(1);
            }}
            placeholder="Search invoices or suppliers…"
          />
          <select
            className="select"
            value={status}
            aria-label="Invoice status"
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="all">All statuses</option>
            {[
              "Draft",
              "Pending Review",
              "Approved",
              "Paid",
              "Partially Paid",
              "Overdue",
              "Rejected",
            ].map((value) => (
              <option key={value}>{value}</option>
            ))}
          </select>
        </div>
        {records.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Invoice</th>
                  <th>Supplier</th>
                  <th>Due date</th>
                  <th>Extraction</th>
                  <th>Status</th>
                  <th className="text-right">Amount</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {records
                  .slice((currentPage - 1) * 10, currentPage * 10)
                  .map((item) => (
                    <tr
                      key={item.id}
                      onClick={() => setSelected(item)}
                      tabIndex={0}
                      role="button"
                      aria-label={`Review invoice ${item.number}`}
                      onKeyDown={(event) =>
                        event.key === "Enter" && setSelected(item)
                      }
                    >
                      <td>
                        <div className="transaction-name">
                          <span className="file-icon">
                            <FileText size={17} />
                          </span>
                          <strong>{item.number || "Untitled invoice"}</strong>
                        </div>
                      </td>
                      <td>{item.supplier}</td>
                      <td className="muted nowrap">{date(item.dueDate)}</td>
                      <td>
                        <span className="confidence">
                          {percent(item.confidence)} <span>confidence</span>
                        </span>
                      </td>
                      <td>
                        <Badge>{item.status}</Badge>
                      </td>
                      <td className="text-right amount nowrap">
                        {money(item.total, item.currency)}
                      </td>
                      <td>
                        <Pencil size={14} />
                      </td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Your invoices, organized"
            description="Upload an invoice and review its extracted details before approval."
            action={
              <Button
                onClick={() => app.upload("invoice")}
                disabled={!app.canEdit}
              >
                Upload your first invoice
              </Button>
            }
          />
        )}
        <Pagination
          page={currentPage}
          setPage={setPage}
          total={records.length}
        />
      </Card>
      {selected && (
        <InvoiceEditor
          key={selected.id}
          invoice={selected}
          close={() => setSelected(null)}
        />
      )}
    </>
  );
}
function InvoiceEditor({
  invoice,
  close,
}: {
  invoice: Invoice;
  close: () => void;
}) {
  const app = useApp();
  const [draft, setDraft] = useState({ ...invoice });
  const [items, setItems] = useState<InvoiceItem[]>(invoice.items);
  const scale =
    10 ** (/^[A-Z]{3}$/.test(draft.currency) ? decimals(draft.currency) : 2);
  function field(key: keyof Invoice, value: unknown) {
    setDraft((current) => ({ ...current, [key]: value }));
  }
  const textFields: [keyof Invoice, string][] = [
    ["number", "Invoice number"],
    ["supplier", "Supplier"],
    ["supplierAddress", "Supplier address"],
    ["customer", "Customer"],
    ["customerAddress", "Customer address"],
    ["taxId", "Tax / VAT ID"],
    ["bankAccount", "Bank account"],
    ["paymentInfo", "Payment information"],
  ];
  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (
      await app.mutate(`/api/invoices/${invoice.id}`, "PATCH", {
        ...Object.fromEntries(
          [
            "number",
            "supplier",
            "supplierAddress",
            "customer",
            "customerAddress",
            "taxId",
            "currency",
            "subtotal",
            "tax",
            "total",
            "paymentInfo",
            "bankAccount",
            "status",
          ].map((key) => [key, draft[key as keyof Invoice]]),
        ),
        items: items.map(
          ({ description, quantity, unitPrice, taxRate, total }) => ({
            description,
            quantity,
            unitPrice,
            taxRate,
            total,
          }),
        ),
        date: draft.date?.slice(0, 10) || null,
        dueDate: draft.dueDate?.slice(0, 10) || null,
      })
    ) {
      close();
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title={`Review ${invoice.number || "invoice"}`}
      description="Review the extracted values against your original document. Amounts are in the selected currency."
      wide
    >
      <div className="review-notice">
        <SparklesIcon />
        <span>
          Extraction confidence: <strong>{percent(invoice.confidence)}</strong>.
          Verify the original before approving.
        </span>
        {invoice.documentId && (
          <a
            className="text-button"
            target="_blank"
            rel="noreferrer"
            href={`/api/documents/${invoice.documentId}/file`}
          >
            View original <ArrowUpRight size={14} />
          </a>
        )}
      </div>
      {Array.isArray(invoice.validation) && invoice.validation.length > 0 && (
        <div className="warning-message">
          {invoice.validation
            .map((value) =>
              typeof value === "string" ? value : JSON.stringify(value),
            )
            .join(" · ")}
        </div>
      )}
      <form onSubmit={save}>
        <div className="form-grid">
          {textFields.map(([key, label]) => (
            <label key={key}>
              {label}
              <Input
                value={String(draft[key] ?? "")}
                onChange={(event) => field(key, event.target.value)}
                required={key === "number" || key === "supplier"}
              />
            </label>
          ))}
          <label>
            Invoice date
            <Input
              type="date"
              value={draft.date?.slice(0, 10) || ""}
              onChange={(event) => field("date", event.target.value)}
            />
          </label>
          <label>
            Due date
            <Input
              type="date"
              value={draft.dueDate?.slice(0, 10) || ""}
              onChange={(event) => field("dueDate", event.target.value)}
            />
          </label>
          <label>
            Currency
            <Input
              value={draft.currency}
              pattern="[A-Z]{3}"
              maxLength={3}
              onChange={(event) =>
                field("currency", event.target.value.toUpperCase())
              }
              required
            />
          </label>
          <label>
            Status
            <select
              className="select"
              value={draft.status}
              onChange={(event) => field("status", event.target.value)}
            >
              {[
                "Draft",
                "Pending Review",
                "Approved",
                "Paid",
                "Partially Paid",
                "Overdue",
                "Rejected",
              ].map((value) => (
                <option key={value}>{value}</option>
              ))}
            </select>
          </label>
        </div>
        <div className="section-title">
          <h3>Line items</h3>
          <div className="heading-actions">
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                const calculated = items.map((item) => ({
                  ...item,
                  total: Math.round(item.quantity * item.unitPrice),
                }));
                const subtotal = calculated.reduce(
                  (sum, item) => sum + item.total,
                  0,
                );
                const tax = calculated.reduce(
                  (sum, item) =>
                    sum + Math.round((item.total * item.taxRate) / 100),
                  0,
                );
                setItems(calculated);
                setDraft((current) => ({
                  ...current,
                  subtotal,
                  tax,
                  total: subtotal + tax,
                }));
              }}
            >
              Recalculate totals
            </Button>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() =>
                setItems([
                  ...items,
                  {
                    description: "",
                    quantity: 1,
                    unitPrice: 0,
                    taxRate: 0,
                    total: 0,
                  },
                ])
              }
            >
              <Plus size={14} /> Add item
            </Button>
          </div>
        </div>
        <div className="table-scroll">
          <table className="editable-table">
            <thead>
              <tr>
                <th>Description</th>
                <th>Qty</th>
                <th>Unit price</th>
                <th>Tax %</th>
                <th>Net total</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {items.map((item, index) => (
                <tr key={index}>
                  <td>
                    <Input
                      aria-label={`Item ${index + 1} description`}
                      value={item.description}
                      onChange={(event) =>
                        setItems(
                          items.map((entry, i) =>
                            i === index
                              ? { ...entry, description: event.target.value }
                              : entry,
                          ),
                        )
                      }
                      required
                    />
                  </td>
                  {(["quantity", "unitPrice", "taxRate", "total"] as const).map(
                    (key) => (
                      <td key={key}>
                        <Input
                          aria-label={`Item ${index + 1} ${key}`}
                          type="number"
                          min={key === "quantity" ? "0.01" : "0"}
                          max={key === "taxRate" ? "100" : undefined}
                          step={
                            key === "unitPrice" || key === "total"
                              ? 1 / scale
                              : "0.01"
                          }
                          value={
                            key === "unitPrice" || key === "total"
                              ? item[key] / scale
                              : item[key]
                          }
                          onChange={(event) =>
                            setItems(
                              items.map((entry, i) =>
                                i === index
                                  ? {
                                      ...entry,
                                      [key]:
                                        key === "unitPrice" || key === "total"
                                          ? Math.round(
                                              Number(event.target.value) *
                                                scale,
                                            )
                                          : Number(event.target.value),
                                    }
                                  : entry,
                              ),
                            )
                          }
                        />
                      </td>
                    ),
                  )}
                  <td>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`Remove item ${index + 1}`}
                      onClick={() =>
                        setItems(items.filter((_, i) => i !== index))
                      }
                    >
                      <Trash2 size={14} />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="form-grid totals-grid">
          {(["subtotal", "tax", "total"] as const).map((key) => (
            <label key={key}>
              {key === "subtotal"
                ? "Subtotal"
                : key === "tax"
                  ? "Tax"
                  : "Total"}{" "}
              · {draft.currency}
              <Input
                type="number"
                min="0"
                step={1 / scale}
                value={draft[key] / scale}
                onChange={(event) =>
                  field(key, Math.round(Number(event.target.value) * scale))
                }
                required
              />
            </label>
          ))}
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={close}>
            Cancel
          </Button>
          <Button disabled={app.busy || !app.canEdit} type="submit">
            <Check size={16} /> Save reviewed invoice
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
function SparklesIcon() {
  return <FileText size={17} />;
}
export function Statements() {
  const app = useApp();
  const [selected, setSelected] = useState<Statement | null>(
    () =>
      app.data.statements.find(
        (item) =>
          item.id === new URLSearchParams(window.location.search).get("record"),
      ) || null,
  );
  return (
    <>
      <PageHeading
        eyebrow="START WITH THE SOURCE"
        title="Bank statements"
        description="Turn account activity into a complete, searchable financial picture."
        actions={
          <Button
            disabled={!app.canEdit}
            onClick={() => app.upload("statement")}
          >
            <Upload size={16} /> Import statement
          </Button>
        }
      />
      <div className="info-banner">
        <Landmark size={20} />
        <div>
          <strong>All your bank activity, one clear view.</strong>
          <p>
            Import CSV, Excel, PDF, or images. Review extracted transactions and
            balance validation before relying on your data.
          </p>
        </div>
      </div>
      {app.data.statements.length ? (
        <div className="statement-grid">
          {app.data.statements.map((item) => (
            <Card key={item.id} className="statement-card">
              <div className="statement-head">
                <span className="bank-icon">
                  <Landmark size={22} />
                </span>
                <Badge tone="blue">{item.currency}</Badge>
              </div>
              <h2>{item.accountName}</h2>
              <p className="mono muted">
                {item.accountNumber || "Account not provided"}
              </p>
              <div className="statement-dates">
                {date(item.periodStart)} <ArrowRight size={13} />{" "}
                {date(item.periodEnd)}
              </div>
              <div className="statement-balances">
                <div>
                  <span>Opening balance</span>
                  <strong>
                    {item.openingBalance === null
                      ? "Not extracted"
                      : money(item.openingBalance, item.currency)}
                  </strong>
                </div>
                <div>
                  <span>Closing balance</span>
                  <strong>
                    {item.closingBalance === null
                      ? "Not extracted"
                      : money(item.closingBalance, item.currency)}
                  </strong>
                </div>
              </div>
              <div className="statement-foot">
                <span>{item.transactions.length} transactions</span>
                <Button
                  variant="secondary"
                  size="sm"
                  onClick={() => setSelected(item)}
                >
                  Review statement <ArrowRight size={14} />
                </Button>
              </div>
            </Card>
          ))}
        </div>
      ) : (
        <Card>
          <Empty
            title="Make your statement"
            description="Import your first bank statement to explore transactions, cash flow, and matching invoices."
            action={
              <Button
                onClick={() => app.upload("statement")}
                disabled={!app.canEdit}
              >
                <Upload size={16} /> Import a statement
              </Button>
            }
          />
        </Card>
      )}
      {selected && (
        <Dialog
          open
          onOpenChange={(open) => !open && setSelected(null)}
          title={selected.accountName}
          description={`${selected.transactions.length} imported transactions · ${selected.currency}`}
          wide
        >
          <div className="detail-section">
            <h3>Import & balance validation</h3>
            <pre className="json-preview">
              {JSON.stringify(selected.validation, null, 2)}
            </pre>
          </div>
          {selected.documentId && (
            <a
              className="button button-secondary"
              href={`/api/documents/${selected.documentId}/file?download=1`}
            >
              <Download size={15} /> Download original
            </a>
          )}
          <TransactionsTable transactions={selected.transactions} />
        </Dialog>
      )}
    </>
  );
}
