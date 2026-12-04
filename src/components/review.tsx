"use client";
import { useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCheck,
  ChevronRight,
  CircleAlert,
  FileText,
  Link2,
  Loader2,
  RotateCcw,
  ScanLine,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import type { Finding, Match } from "@/lib/types";
import { money, toMinor } from "@/lib/utils";
import { date, percent } from "@/lib/client";
import { Badge, Empty, ExportMenu, PageHeading, useApp } from "./shared";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog } from "./ui/dialog";
import { Input } from "./ui/input";
export function Reconciliation() {
  const app = useApp();
  const [filter, setFilter] = useState("all");
  const [manual, setManual] = useState(false);
  const [manualSeed, setManualSeed] = useState<Match | null>(null);
  const [selected, setSelected] = useState<Match | null>(null);
  const records = app.data.matches.filter(
    (item) => filter === "all" || item.status === filter,
  );
  const approved = app.data.matches.filter(
    (item) => item.status === "Approved",
  ).length;
  return (
    <>
      <PageHeading
        eyebrow="WHEN THE PIECES COME TOGETHER"
        title="Reconciliation"
        description="Connect your payments and invoices. Keep the final decision in your hands."
        actions={
          <>
            <Button
              variant="secondary"
              disabled={app.busy || !app.canEdit}
              onClick={() => {
                setManualSeed(null);
                setManual(true);
              }}
            >
              <Link2 size={16} /> Match manually
            </Button>
            <Button
              disabled={app.busy || !app.canEdit}
              onClick={() => app.mutate("/api/reconciliation/scan", "POST")}
            >
              <Sparkles size={16} /> Find matches
            </Button>
          </>
        }
      />
      <div className="mini-stats">
        <Card>
          <span>Approved matches</span>
          <strong className="positive">
            {approved}
            <small>allocations recorded</small>
          </strong>
        </Card>
        <Card>
          <span>Suggested matches</span>
          <strong>
            {
              app.data.matches.filter(
                (item) => item.status === "Potential Match",
              ).length
            }
            <small>ready for your review</small>
          </strong>
        </Card>
        <Card>
          <span>Unmatched transactions · {app.currency}</span>
          <strong>
            {app.data.overview.unmatchedTransactions}
            <small>more pieces to connect</small>
          </strong>
        </Card>
      </div>
      <div className="info-banner">
        <ShieldCheck size={20} />
        <div>
          <strong>Suggested by the system. Approved by you.</strong>
          <p>
            Matches compare amount, reference, counterparty and date. Review the
            evidence before allocating a payment.
          </p>
        </div>
      </div>
      <Card>
        <div className="table-toolbar">
          <div className="tabs">
            {[
              ["all", "All matches"],
              ["Potential Match", "Suggested"],
              ["Approved", "Approved"],
              ["Reversed", "Reversed"],
            ].map(([value, label]) => (
              <button
                key={value}
                className={filter === value ? "active" : ""}
                onClick={() => setFilter(value)}
              >
                {label}
              </button>
            ))}
          </div>
          <span className="muted small">{records.length} matches</span>
        </div>
        {records.length ? (
          <div className="matches-list">
            {records.map((item) => (
              <div className="match-row" key={item.id}>
                <div className="match-pair">
                  <div>
                    <span className="eyebrow">TRANSACTION</span>
                    <strong>
                      {item.transaction?.recipient || item.transaction?.sender}
                    </strong>
                    <span>
                      {date(item.transaction?.date)} ·{" "}
                      {money(
                        item.amount,
                        item.transaction?.currency || app.currency,
                      )}
                    </span>
                  </div>
                  <span className="match-link">
                    <Link2 size={19} />
                  </span>
                  <div>
                    <span className="eyebrow">INVOICE</span>
                    <strong>{item.invoice?.number}</strong>
                    <span>
                      {item.invoice?.supplier} ·{" "}
                      {money(
                        item.invoiceAmount,
                        item.invoice?.currency || app.currency,
                      )}
                    </span>
                  </div>
                </div>
                <div className="match-confidence">
                  <strong>{percent(item.confidence)}</strong>
                  <span>confidence</span>
                </div>
                <Badge>{item.status}</Badge>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => setSelected(item)}
                >
                  Review <ChevronRight size={14} />
                </Button>
              </div>
            ))}
          </div>
        ) : (
          <Empty
            title="Ready to connect the dots"
            description="Scan your transactions and invoices to find potential matches."
            action={
              <Button
                disabled={app.busy || !app.canEdit}
                onClick={() => app.mutate("/api/reconciliation/scan", "POST")}
              >
                <Sparkles size={16} /> Find matches
              </Button>
            }
          />
        )}
      </Card>
      {selected && (
        <Dialog
          open
          onOpenChange={(open) => !open && setSelected(null)}
          title="Review match"
          description="A match only changes your books after your approval."
        >
          <div className="match-detail">
            <div>
              <span>Transaction allocation</span>
              <strong>
                {money(selected.amount, selected.transaction.currency)}
              </strong>
              <p>{selected.transaction.description}</p>
            </div>
            <ArrowRight size={20} />
            <div>
              <span>Invoice allocation</span>
              <strong>
                {money(selected.invoiceAmount, selected.invoice.currency)}
              </strong>
              <p>
                {selected.invoice.number} · {selected.invoice.supplier}
              </p>
            </div>
          </div>
          <div className="review-notice">
            <CheckCheck size={20} />
            <span>
              <strong>{percent(selected.confidence)} confidence</strong>
              <br />
              {selected.explanation}
            </span>
          </div>
          <h3>Matching evidence</h3>
          <pre className="json-preview">
            {JSON.stringify(selected.criteria, null, 2)}
          </pre>
          <div className="detail-row">
            <span>Recorded fee</span>
            <strong>
              {money(selected.fee, selected.transaction.currency)}
            </strong>
          </div>
          {selected.exchangeRate && (
            <div className="detail-row">
              <span>Exchange rate</span>
              <strong>{selected.exchangeRate}</strong>
            </div>
          )}
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setSelected(null)}>
              Close
            </Button>
            {selected.status === "Approved" ? (
              <Button
                variant="danger"
                disabled={app.busy || !app.canEdit}
                onClick={async () => {
                  if (
                    await app.mutate(
                      `/api/reconciliation/${selected.id}/reverse`,
                      "POST",
                    )
                  )
                    setSelected(null);
                }}
              >
                <RotateCcw size={15} /> Reverse allocation
              </Button>
            ) : selected.status === "Potential Match" ? (
              <Button
                disabled={app.busy || !app.canEdit}
                onClick={async () => {
                  if (
                    selected.transaction.currency !== selected.invoice.currency
                  ) {
                    setManualSeed(selected);
                    setSelected(null);
                    setManual(true);
                    return;
                  }
                  if (
                    await app.mutate(
                      `/api/reconciliation/${selected.id}/approve`,
                      "POST",
                    )
                  )
                    setSelected(null);
                }}
              >
                <Check size={15} />{" "}
                {selected.transaction.currency !== selected.invoice.currency
                  ? "Review FX allocation"
                  : "Approve match"}
              </Button>
            ) : null}
          </div>
        </Dialog>
      )}
      {manual && (
        <ManualMatch initial={manualSeed} close={() => setManual(false)} />
      )}
    </>
  );
}
function ManualMatch({
  close,
  initial,
}: {
  close: () => void;
  initial: Match | null;
}) {
  const app = useApp();
  const [transactionId, setTransactionId] = useState(
    initial?.transactionId || "",
  );
  const [invoiceId, setInvoiceId] = useState(initial?.invoiceId || "");
  const transaction = app.data.transactions.find(
    (item) => item.id === transactionId,
  );
  const invoice = app.data.invoices.find((item) => item.id === invoiceId);
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      if (!transaction || !invoice)
        throw new Error("Choose a transaction and an invoice.");
      const body = {
        transactionId,
        invoiceId,
        amount: toMinor(String(values.amount), transaction.currency),
        invoiceAmount: toMinor(String(values.invoiceAmount), invoice.currency),
        fee: toMinor(String(values.fee || "0"), transaction.currency),
        ...(values.exchangeRate
          ? { exchangeRate: Number(values.exchangeRate) }
          : {}),
      };
      if (await app.mutate("/api/reconciliation/manual", "POST", body)) close();
    } catch (error) {
      app.notify((error as Error).message, true);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title="Allocate a payment"
      description="Use partial amounts to split payments. The bank consumes principal + fee for outgoing and principal − fee for incoming. FX is invoice currency per transaction currency."
    >
      <form onSubmit={submit}>
        <label>
          Transaction
          <select
            className="select"
            value={transactionId}
            onChange={(event) => setTransactionId(event.target.value)}
            required
          >
            <option value="">Choose transaction</option>
            {app.data.transactions.map((item) => (
              <option key={item.id} value={item.id}>
                {item.recipient} · {money(item.amount, item.currency)} ·{" "}
                {item.reference}
              </option>
            ))}
          </select>
        </label>
        <label>
          Invoice
          <select
            className="select"
            value={invoiceId}
            onChange={(event) => setInvoiceId(event.target.value)}
            required
          >
            <option value="">Choose invoice</option>
            {app.data.invoices.map((item) => (
              <option key={item.id} value={item.id}>
                {item.number} · {item.supplier} ·{" "}
                {money(item.total, item.currency)}
              </option>
            ))}
          </select>
        </label>
        <div className="form-grid">
          <label>
            Transaction allocation ({transaction?.currency || "currency"})
            <Input name="amount" type="number" min="0" step="any" required />
          </label>
          <label>
            Invoice allocation ({invoice?.currency || "currency"})
            <Input
              name="invoiceAmount"
              type="number"
              min="0"
              step="any"
              required
            />
          </label>
          <label>
            Fee ({transaction?.currency || "currency"})
            <Input
              name="fee"
              type="number"
              min="0"
              step="any"
              defaultValue="0"
            />
          </label>
          <label>
            FX rate (invoice / transaction)
            <Input
              name="exchangeRate"
              type="number"
              min="0.00000001"
              step="any"
              placeholder="1 for same currency"
              required={
                !!transaction &&
                !!invoice &&
                transaction.currency !== invoice.currency
              }
            />
          </label>
        </div>
        <div className="modal-actions">
          <Button variant="secondary" type="button" onClick={close}>
            Cancel
          </Button>
          <Button disabled={app.busy} type="submit">
            <Check size={16} /> Approve allocation
          </Button>
        </div>
      </form>
    </Dialog>
  );
}
export function Risk() {
  const app = useApp();
  const [filter, setFilter] = useState("all");
  const [priority, setPriority] = useState("all");
  const [selected, setSelected] = useState<Finding | null>(
    () =>
      app.data.findings.find(
        (item) =>
          item.id === new URLSearchParams(window.location.search).get("record"),
      ) || null,
  );
  const records = app.data.findings.filter(
    (item) =>
      (filter === "all" || item.status === filter) &&
      (priority === "all" || item.priority.toLowerCase() === priority),
  );
  return (
    <>
      <PageHeading
        eyebrow="CONFIDENCE BEGINS WITH A CLOSER LOOK"
        title="Risk & anomalies"
        description="Spot unusual patterns, understand the evidence, and decide what needs attention."
        actions={
          <>
            <ExportMenu type="findings" />
            <Button
              disabled={app.busy || !app.canEdit}
              onClick={() => app.mutate("/api/findings/scan", "POST")}
            >
              <ScanLine size={16} /> Scan for anomalies
            </Button>
          </>
        }
      />
      <div className="mini-stats">
        {[
          ["high", "High priority"],
          ["medium", "Medium priority"],
          ["low", "Low priority"],
        ].map(([value, label]) => (
          <Card key={value}>
            <span>{label}</span>
            <strong
              className={
                value === "high"
                  ? "negative"
                  : value === "medium"
                    ? "amber"
                    : ""
              }
            >
              {
                app.data.findings.filter(
                  (item) =>
                    item.priority.toLowerCase() === value &&
                    !["Confirmed", "Dismissed"].includes(item.status),
                ).length
              }
              <small>open findings</small>
            </strong>
          </Card>
        ))}
      </div>
      <div className="info-banner">
        <CircleAlert size={20} />
        <div>
          <strong>A signal to investigate, never a verdict.</strong>
          <p>
            Findings identify unusual activity using your configured rules. They
            are review priorities, not determinations of fraud.
          </p>
        </div>
        <button
          className="text-button"
          onClick={() => app.navigate("settings")}
        >
          Configure rules <ArrowRight size={14} />
        </button>
      </div>
      <Card>
        <div className="table-toolbar">
          <div className="tabs">
            {["all", "New", "Under Review", "Confirmed", "Dismissed"].map(
              (value) => (
                <button
                  key={value}
                  className={filter === value ? "active" : ""}
                  onClick={() => setFilter(value)}
                >
                  {value === "all" ? "All findings" : value}
                </button>
              ),
            )}
          </div>
          <select
            className="select"
            aria-label="Finding priority"
            value={priority}
            onChange={(event) => setPriority(event.target.value)}
          >
            <option value="all">All priorities</option>
            <option value="high">High priority</option>
            <option value="medium">Medium priority</option>
            <option value="low">Low priority</option>
          </select>
        </div>
        {records.length ? (
          <div className="findings-list">
            {records.map((item) => (
              <button
                className="finding-row"
                key={item.id}
                onClick={() => setSelected(item)}
              >
                <span className={`finding-icon ${item.priority.toLowerCase()}`}>
                  <CircleAlert size={19} />
                </span>
                <div className="finding-copy">
                  <div>
                    <h3>{item.category}</h3>
                    <Badge>{item.priority}</Badge>
                  </div>
                  <p>{item.explanation}</p>
                  <small>
                    {date(item.createdAt)} ·{" "}
                    {item.transaction?.reference ||
                      item.invoice?.number ||
                      "Workspace finding"}
                  </small>
                </div>
                <Badge>{item.status}</Badge>
                <ChevronRight size={18} />
              </button>
            ))}
          </div>
        ) : (
          <Empty
            title="No findings in this view"
            description="Run a scan to check your workspace against the current review rules."
          />
        )}
      </Card>
      {selected && (
        <Dialog
          open
          onOpenChange={(open) => !open && setSelected(null)}
          title={selected.category}
          description="Review the evidence and record your decision."
        >
          <div className="detail-row">
            <Badge>{selected.priority}</Badge>
            <Badge>{selected.status}</Badge>
          </div>
          <p className="detail-description">{selected.explanation}</p>
          <h3>Evidence</h3>
          <pre className="json-preview">
            {JSON.stringify(selected.evidence, null, 2)}
          </pre>
          <div className="review-notice">
            <ShieldCheck size={20} />
            <div>
              <strong>Suggested next step</strong>
              <p>{selected.nextStep}</p>
            </div>
          </div>
          {selected.transaction && (
            <Button
              variant="secondary"
              onClick={() => {
                app.transaction(selected.transaction!);
                setSelected(null);
              }}
            >
              View transaction <ArrowUpRightIcon />
            </Button>
          )}
          <div className="modal-actions">
            <label className="flex-1">
              Review status
              <select
                className="select"
                defaultValue={selected.status}
                disabled={app.busy || !app.canEdit}
                onChange={async (event) => {
                  if (
                    await app.mutate(`/api/findings/${selected.id}`, "PATCH", {
                      status: event.target.value,
                    })
                  )
                    setSelected(null);
                }}
              >
                {["New", "Under Review", "Confirmed", "Dismissed"].map(
                  (value) => (
                    <option key={value}>{value}</option>
                  ),
                )}
              </select>
            </label>
          </div>
        </Dialog>
      )}
    </>
  );
}
function ArrowUpRightIcon() {
  return <ArrowRight size={15} />;
}
