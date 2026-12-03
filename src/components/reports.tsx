"use client";
import { useState } from "react";
import {
  ArrowDownToLine,
  ArrowRight,
  BarChart3,
  CalendarDays,
  FileBarChart2,
  FileText,
  Plus,
} from "lucide-react";
import type { Report } from "@/lib/types";
import { date } from "@/lib/client";
import { money } from "@/lib/utils";
import { Badge, Empty, ExportMenu, PageHeading, useApp } from "./shared";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog } from "./ui/dialog";
import { Input } from "./ui/input";
const types = [
  "Monthly financial",
  "Transactions",
  "Expenses",
  "Revenue",
  "Invoices",
  "Outstanding payments",
  "Reconciliation",
  "Anomalies",
  "Custom",
];
export function Reports() {
  const app = useApp();
  const [create, setCreate] = useState(false);
  const [type, setType] = useState(types[0]);
  const [selected, setSelected] = useState<Report | null>(null);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    if (await app.mutate("/api/reports", "POST", { ...values, type })) {
      setCreate(false);
    }
  }
  const earliest = app.data.transactions
    .reduce(
      (result, item) => (item.date < result ? item.date : result),
      new Date().toISOString(),
    )
    .slice(0, 10);
  return (
    <>
      <PageHeading
        eyebrow="FROM INFORMATION TO UNDERSTANDING"
        title="Reports"
        description="Turn your financial activity into something you can act on — and share."
        actions={
          <Button disabled={!app.canEdit} onClick={() => setCreate(true)}>
            <Plus size={16} /> Generate report
          </Button>
        }
      />
      <div className="report-templates">
        {[
          {
            name: "Monthly financial",
            title: "The complete picture",
            description:
              "Income, expenses, cash flow, and outstanding balances.",
            icon: BarChart3,
          },
          {
            name: "Reconciliation",
            title: "Every payment accounted for",
            description:
              "Review allocations, unmatched records, and exceptions.",
            icon: FileBarChart2,
          },
          {
            name: "Anomalies",
            title: "A more informed review",
            description: "Bring unusual activity and its evidence into focus.",
            icon: FileText,
          },
        ].map((item) => (
          <button
            className="panel report-template"
            key={item.name}
            onClick={() => {
              setType(item.name);
              setCreate(true);
            }}
          >
            <span className="report-icon">
              <item.icon size={23} />
            </span>
            <h3>{item.title}</h3>
            <p>{item.description}</p>
            <span className="text-button">
              Create report <ArrowRight size={14} />
            </span>
          </button>
        ))}
      </div>
      <Card>
        <div className="panel-heading">
          <div>
            <h2>Your reports</h2>
            <p>Saved snapshots of your financial workspace.</p>
          </div>
          <span className="small-chip">{app.data.reports.length} reports</span>
        </div>
        {app.data.reports.length ? (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Report</th>
                  <th>Period</th>
                  <th>Currency</th>
                  <th>Created</th>
                  <th>Download</th>
                </tr>
              </thead>
              <tbody>
                {app.data.reports.map((item) => (
                  <tr key={item.id}>
                    <td>
                      <button
                        className="record-link"
                        onClick={() => setSelected(item)}
                      >
                        <span className="file-icon">
                          <FileBarChart2 size={19} />
                        </span>
                        <span>
                          <strong>{item.title}</strong>
                          <small>{item.type}</small>
                        </span>
                      </button>
                    </td>
                    <td className="muted nowrap">
                      {date(item.startDate)} – {date(item.endDate)}
                    </td>
                    <td>
                      <span className="category-pill">{item.currency}</span>
                    </td>
                    <td className="muted nowrap">{date(item.createdAt)}</td>
                    <td>
                      <ExportMenu
                        type="report"
                        options={{ id: item.id, currency: item.currency }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty
            title="Your next insight, ready to share"
            description="Generate a report for a date range and download it as PDF, CSV, or Excel."
            action={
              <Button onClick={() => setCreate(true)} disabled={!app.canEdit}>
                Create your first report
              </Button>
            }
          />
        )}
      </Card>
      {create && (
        <Dialog
          open
          onOpenChange={setCreate}
          title="Create a financial report"
          description="Choose a scope and date range. Each report uses one currency."
        >
          <form onSubmit={submit}>
            <label>
              Report type
              <select
                className="select"
                value={type}
                onChange={(event) => setType(event.target.value)}
              >
                {types.map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <div className="form-grid">
              <label>
                From
                <Input
                  name="start"
                  type="date"
                  defaultValue={earliest}
                  required
                />
              </label>
              <label>
                Through
                <Input
                  name="end"
                  type="date"
                  defaultValue={new Date().toISOString().slice(0, 10)}
                  required
                />
              </label>
            </div>
            <label>
              Currency
              <select
                name="currency"
                className="select"
                defaultValue={app.currency}
              >
                {Array.from(
                  new Set([app.currency, ...app.data.overview.currencies]),
                ).map((value) => (
                  <option key={value}>{value}</option>
                ))}
              </select>
            </label>
            <div className="modal-actions">
              <Button
                type="button"
                variant="secondary"
                onClick={() => setCreate(false)}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={app.busy || !app.canEdit}>
                <FileBarChart2 size={16} /> Generate report
              </Button>
            </div>
          </form>
        </Dialog>
      )}
      {selected && (
        <Dialog
          open
          onOpenChange={(open) => !open && setSelected(null)}
          title={selected.title}
          description={`${date(selected.startDate)} – ${date(selected.endDate)} · ${selected.currency}`}
          wide
        >
          <div className="document-detail-top">
            <Badge tone="green">Saved snapshot</Badge>
            <ExportMenu
              type="report"
              options={{ id: selected.id, currency: selected.currency }}
            />
          </div>
          <ReportPreview data={selected.data} />
        </Dialog>
      )}
    </>
  );
}
const monetaryKeys = new Set([
  "incoming",
  "outgoing",
  "netCashFlow",
  "invoiceValue",
  "outstandingValue",
  "amount",
  "subtotal",
  "tax",
  "total",
  "fee",
  "fees",
  "invoiceAmount",
  "bankAmount",
  "unallocatedAmount",
  "outstandingAmount",
  "allocatedBankAmount",
]);
function readableKey(key: string) {
  return key
    .replace(/([A-Z])/g, " $1")
    .replace(/^./, (letter) => letter.toUpperCase());
}
function reportValue(key: string, value: unknown, currency: string) {
  if (typeof value === "number" && monetaryKeys.has(key))
    return money(value, currency);
  if (value === null || value === undefined) return "—";
  if (typeof value === "number") return value.toLocaleString();
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}
function ReportPreview({ data }: { data: unknown }) {
  if (!data || typeof data !== "object") return <p>{String(data)}</p>;
  const content = data as Record<string, unknown>;
  const currency = String(content.currency || "EUR");
  return (
    <div className="report-preview">
      <div className="settings-note">
        Amounts shown in {currency}. Different currencies are never added
        together. The saved export contains the full report.
      </div>
      {Object.entries(content)
        .filter(
          ([key]) =>
            ![
              "version",
              "amountUnit",
              "totals",
              "currency",
              "start",
              "end",
            ].includes(key),
        )
        .map(([key, value]) => (
          <section key={key}>
            <h3>{readableKey(key)}</h3>
            {Array.isArray(value) ? (
              <div className="table-scroll">
                {value.length > 0 && typeof value[0] === "object" ? (
                  <table>
                    <thead>
                      <tr>
                        {Object.keys(value[0])
                          .filter(
                            (key) =>
                              typeof value[0][key] !== "object" &&
                              !["id", "transactionId", "invoiceId"].includes(
                                key,
                              ),
                          )
                          .map((key) => (
                            <th key={key}>{readableKey(key)}</th>
                          ))}
                      </tr>
                    </thead>
                    <tbody>
                      {value.slice(0, 100).map((row, index) => (
                        <tr key={index}>
                          {Object.keys(value[0])
                            .filter(
                              (key) =>
                                typeof value[0][key] !== "object" &&
                                !["id", "transactionId", "invoiceId"].includes(
                                  key,
                                ),
                            )
                            .map((key) => (
                              <td key={key}>
                                {reportValue(
                                  key,
                                  row[key],
                                  key === "invoiceAmount"
                                    ? row.invoiceCurrency || currency
                                    : row.currency || currency,
                                )}
                              </td>
                            ))}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                ) : (
                  <p>
                    {value.length
                      ? value.join(", ")
                      : "No records in this period."}
                  </p>
                )}
                {value.length > 100 && (
                  <p className="settings-note">
                    Showing the first 100 rows. Download the report for all
                    records.
                  </p>
                )}
              </div>
            ) : value && typeof value === "object" ? (
              <dl className="detail-grid">
                {Object.entries(value).map(([label, entry]) => (
                  <div key={label}>
                    <dt>{readableKey(label)}</dt>
                    <dd>{reportValue(label, entry, currency)}</dd>
                  </div>
                ))}
              </dl>
            ) : (
              <p>{reportValue(key, value, currency)}</p>
            )}
          </section>
        ))}
    </div>
  );
}
