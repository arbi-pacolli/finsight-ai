import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, test, type TestContext } from "node:test";
import type { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import {
  approveMatch,
  createManualMatch,
  detectAnomalies,
  generateReport,
  getOverview,
  reverseMatch,
  suggestMatches,
} from "../src/lib/analysis";

after(async () => {
  await db.$disconnect();
});

async function fixture(t: TestContext, settings: Prisma.InputJsonValue = {}) {
  const workspace = await db.workspace.create({
    data: { name: `Analysis test ${randomUUID()}`, settings },
  });
  t.after(async () => {
    await db.workspace.delete({ where: { id: workspace.id } });
  });
  const transaction = (
    overrides: Partial<Prisma.TransactionUncheckedCreateInput> = {},
  ) =>
    db.transaction.create({
      data: {
        workspaceId: workspace.id,
        externalId: randomUUID(),
        date: new Date("2026-11-02T12:00:00Z"),
        sender: "Our Business",
        recipient: "Acme Supplies",
        amount: 10_000,
        currency: "EUR",
        direction: "Outgoing",
        description: "Office supplies",
        ...overrides,
      },
    });
  const invoice = (
    overrides: Partial<Prisma.InvoiceUncheckedCreateInput> = {},
  ) =>
    db.invoice.create({
      data: {
        workspaceId: workspace.id,
        number: `INV-${randomUUID().slice(0, 8)}`,
        supplier: "Acme Supplies",
        customer: "Our Business",
        date: new Date("2026-11-01T00:00:00Z"),
        subtotal: 10_000,
        tax: 0,
        total: 10_000,
        currency: "EUR",
        status: "Approved",
        ...overrides,
      },
    });
  return { workspaceId: workspace.id, transaction, invoice };
}

test("overview uses recorded bank amounts, remaining allocations and one currency", async (t) => {
  const f = await fixture(t);
  const outgoing = await f.transaction({ amount: 6000 });
  await f.transaction({
    amount: 20_000,
    direction: "Incoming",
    sender: "Client",
  });
  await f.transaction({ amount: 999_999, currency: "USD" });
  await f.transaction({ amount: 100_000, status: "Failed" });
  const invoice = await f.invoice();
  await f.invoice({ total: 999_999, subtotal: 999_999, currency: "USD" });
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: outgoing.id,
    invoiceId: invoice.id,
    amount: 5000,
    invoiceAmount: 5000,
  });
  const overview = await getOverview(f.workspaceId, "EUR");
  assert.equal(overview.incoming, 20_000);
  assert.equal(overview.outgoing, 6000);
  assert.equal(overview.netCashFlow, 14_000);
  assert.equal(overview.invoiceValue, 10_000);
  assert.equal(overview.outstandingValue, 5000);
  assert.equal(overview.outstandingInvoices, 1);
  assert.equal(overview.unmatchedTransactions, 2);
  assert.equal(overview.transactionCount, 2);
  assert.deepEqual(overview.currencies, ["EUR", "USD"]);
  assert.deepEqual(overview.chart, [
    { date: "2026-11-02", incoming: 20_000, outgoing: 6000 },
  ]);
  assert.deepEqual(overview.categories, [
    { name: "Uncategorized", value: 6000 },
  ]);
});

test("suggestions require counterparty or reference evidence and preserve human decisions", async (t) => {
  const f = await fixture(t);
  const transaction = await f.transaction({ reference: "Payment INV-2026-42" });
  const invoice = await f.invoice({ number: "INV-2026-42" });
  const unrelated = await f.invoice({
    supplier: "Completely Different Vendor",
    number: "UNRELATED-99",
  });
  const matches = await suggestMatches(f.workspaceId);
  const candidate = matches.find(
    (match) =>
      match.transactionId === transaction.id && match.invoiceId === invoice.id,
  );
  assert.ok(candidate);
  assert.equal(candidate.status, "Potential Match");
  assert.ok(candidate.confidence > 0.9);
  assert.equal(
    matches.some((match) => match.invoiceId === unrelated.id),
    false,
  );
  assert.ok(Array.isArray(candidate.criteria));
  await db.reconciliationMatch.update({
    where: { id: candidate.id, workspaceId: f.workspaceId },
    data: { status: "Dismissed" },
  });
  const rescanned = await suggestMatches(f.workspaceId);
  assert.equal(
    rescanned.find((match) => match.id === candidate.id)?.status,
    "Dismissed",
  );
  await assert.rejects(
    approveMatch(f.workspaceId, "reviewer", candidate.id),
    /dismissed/,
  );
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: transaction.id,
    invoiceId: invoice.id,
    amount: 10_000,
    invoiceAmount: 10_000,
  });
  assert.equal(
    (await suggestMatches(f.workspaceId)).find(
      (match) => match.id === candidate.id,
    )?.status,
    "Approved",
  );
});

test("one payment can settle multiple invoices and a reversal restores its balance", async (t) => {
  const f = await fixture(t);
  const transaction = await f.transaction();
  const first = await f.invoice({ total: 6000, subtotal: 6000 });
  const second = await f.invoice({ total: 4000, subtotal: 4000 });
  const a = await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: transaction.id,
    invoiceId: first.id,
    amount: 6000,
    invoiceAmount: 6000,
  });
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: transaction.id,
    invoiceId: second.id,
    amount: 4000,
    invoiceAmount: 4000,
  });
  assert.equal((await getOverview(f.workspaceId)).unmatchedTransactions, 0);
  assert.equal((await getOverview(f.workspaceId)).paidInvoices, 2);
  await approveMatch(f.workspaceId, "reviewer", a.id);
  assert.equal(
    await db.auditLog.count({
      where: { workspaceId: f.workspaceId, action: "Reconciliation approved" },
    }),
    2,
  );
  await reverseMatch(f.workspaceId, "reviewer", a.id);
  await reverseMatch(f.workspaceId, "reviewer", a.id);
  assert.equal(
    (
      await db.invoice.findFirstOrThrow({
        where: { id: first.id, workspaceId: f.workspaceId },
      })
    ).status,
    "Approved",
  );
  assert.equal((await getOverview(f.workspaceId)).unmatchedTransactions, 1);
  assert.equal((await getOverview(f.workspaceId)).outstandingValue, 6000);
  assert.equal(
    await db.auditLog.count({
      where: { workspaceId: f.workspaceId, action: "Reconciliation reversed" },
    }),
    1,
  );
});

test("partial payments update statuses and excess allocations roll back all writes", async (t) => {
  const f = await fixture(t);
  const invoice = await f.invoice();
  const first = await f.transaction({ amount: 4000 });
  const second = await f.transaction({ amount: 7000 });
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: first.id,
    invoiceId: invoice.id,
    amount: 4000,
    invoiceAmount: 4000,
  });
  assert.equal(
    (
      await db.invoice.findFirstOrThrow({
        where: { id: invoice.id, workspaceId: f.workspaceId },
      })
    ).status,
    "Partially Paid",
  );
  await assert.rejects(
    createManualMatch(f.workspaceId, "reviewer", {
      transactionId: second.id,
      invoiceId: invoice.id,
      amount: 7000,
      invoiceAmount: 7000,
    }),
    /invoice.*remaining/,
  );
  assert.equal(
    await db.reconciliationMatch.count({
      where: { workspaceId: f.workspaceId, transactionId: second.id },
    }),
    0,
  );
  assert.equal(
    await db.auditLog.count({ where: { workspaceId: f.workspaceId } }),
    1,
  );
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: second.id,
    invoiceId: invoice.id,
    amount: 6000,
    invoiceAmount: 6000,
  });
  assert.equal(
    (
      await db.invoice.findFirstOrThrow({
        where: { id: invoice.id, workspaceId: f.workspaceId },
      })
    ).status,
    "Paid",
  );
});

test("outgoing charges and incoming withheld fees consume the actual bank balance", async (t) => {
  const f = await fixture(t);
  const outgoing = await f.transaction({ amount: 10_500 });
  const incoming = await f.transaction({ amount: 9800, direction: "Incoming" });
  const expense = await f.invoice();
  const revenue = await f.invoice();
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: outgoing.id,
    invoiceId: expense.id,
    amount: 10_000,
    invoiceAmount: 10_000,
    fee: 500,
  });
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: incoming.id,
    invoiceId: revenue.id,
    amount: 10_000,
    invoiceAmount: 10_000,
    fee: 200,
  });
  const overview = await getOverview(f.workspaceId);
  assert.equal(overview.unmatchedTransactions, 0);
  assert.equal(overview.paidInvoices, 2);
  assert.equal(overview.netCashFlow, -700);
});

test("cross-currency approval requires an explicit rate and respects currency precision", async (t) => {
  const f = await fixture(t);
  const transaction = await f.transaction({ currency: "USD" });
  const invoice = await f.invoice({ total: 9200, subtotal: 9200 });
  const input = {
    transactionId: transaction.id,
    invoiceId: invoice.id,
    amount: 10_000,
    invoiceAmount: 9200,
  };
  await assert.rejects(
    createManualMatch(f.workspaceId, "reviewer", input),
    /explicit positive exchange rate/,
  );
  await assert.rejects(
    createManualMatch(f.workspaceId, "reviewer", {
      ...input,
      exchangeRate: 1.1,
    }),
    /does not agree/,
  );
  assert.equal(
    await db.reconciliationMatch.count({
      where: { workspaceId: f.workspaceId },
    }),
    0,
  );
  const approved = await createManualMatch(f.workspaceId, "reviewer", {
    ...input,
    exchangeRate: 0.92,
  });
  assert.equal(approved.exchangeRate, 0.92);
  const yen = await f.transaction({ currency: "JPY", amount: 10_000 });
  const euro = await f.invoice({ total: 6000, subtotal: 6000 });
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: yen.id,
    invoiceId: euro.id,
    amount: 10_000,
    invoiceAmount: 6000,
    exchangeRate: 0.006,
  });
  assert.equal(
    (await getOverview(f.workspaceId, "JPY")).unmatchedTransactions,
    0,
  );
});

test("workspace isolation rejects foreign matches and foreign manual targets", async (t) => {
  const own = await fixture(t);
  const foreign = await fixture(t);
  const transaction = await own.transaction();
  const invoice = await foreign.invoice();
  await assert.rejects(
    createManualMatch(own.workspaceId, "reviewer", {
      transactionId: transaction.id,
      invoiceId: invoice.id,
      amount: 10_000,
      invoiceAmount: 10_000,
    }),
    /belong to this workspace/,
  );
  const foreignTransaction = await foreign.transaction();
  const match = await createManualMatch(foreign.workspaceId, "reviewer", {
    transactionId: foreignTransaction.id,
    invoiceId: invoice.id,
    amount: 10_000,
    invoiceAmount: 10_000,
  });
  await assert.rejects(
    approveMatch(own.workspaceId, "reviewer", match.id),
    /not found/,
  );
  await assert.rejects(
    reverseMatch(own.workspaceId, "reviewer", match.id),
    /not found/,
  );
  assert.equal(
    await db.reconciliationMatch.count({
      where: { workspaceId: own.workspaceId },
    }),
    0,
  );
  assert.equal((await getOverview(own.workspaceId)).invoiceValue, 0);
});

test("simultaneous approvals cannot allocate one payment twice", async (t) => {
  const f = await fixture(t);
  const transaction = await f.transaction();
  const first = await f.invoice({ total: 8000, subtotal: 8000 });
  const second = await f.invoice({ total: 8000, subtotal: 8000 });
  const outcomes = await Promise.allSettled(
    [first, second].map((invoice) =>
      createManualMatch(f.workspaceId, "reviewer", {
        transactionId: transaction.id,
        invoiceId: invoice.id,
        amount: 8000,
        invoiceAmount: 8000,
      }),
    ),
  );
  assert.equal(
    outcomes.filter((result) => result.status === "fulfilled").length,
    1,
  );
  const failure = outcomes.find(
    (result) => result.status === "rejected",
  ) as PromiseRejectedResult;
  assert.match(String(failure.reason), /remaining unallocated balance/);
  const matches = await db.reconciliationMatch.findMany({
    where: { workspaceId: f.workspaceId, status: "Approved" },
  });
  assert.equal(
    matches.reduce((total, match) => total + match.amount + match.fee, 0),
    8000,
  );
});

test("simultaneous payments cannot settle more than one invoice balance", async (t) => {
  const f = await fixture(t);
  const invoice = await f.invoice();
  const first = await f.transaction({ amount: 8000 });
  const second = await f.transaction({ amount: 8000 });
  const outcomes = await Promise.allSettled(
    [first, second].map((transaction) =>
      createManualMatch(f.workspaceId, "reviewer", {
        transactionId: transaction.id,
        invoiceId: invoice.id,
        amount: 8000,
        invoiceAmount: 8000,
      }),
    ),
  );
  assert.equal(
    outcomes.filter((result) => result.status === "fulfilled").length,
    1,
  );
  const failure = outcomes.find(
    (result) => result.status === "rejected",
  ) as PromiseRejectedResult;
  assert.match(
    String(failure.reason),
    /invoice.*remaining outstanding balance/,
  );
  assert.equal((await getOverview(f.workspaceId)).outstandingValue, 2000);
});

test("invalid minor units, fee overflow and unsupported same-currency conversion leave no allocation", async (t) => {
  const f = await fixture(t);
  const transaction = await f.transaction();
  const invoice = await f.invoice();
  const input = {
    transactionId: transaction.id,
    invoiceId: invoice.id,
    amount: 10_000,
    invoiceAmount: 10_000,
  };
  await assert.rejects(
    createManualMatch(f.workspaceId, "reviewer", { ...input, amount: 1.5 }),
    /positive integer/,
  );
  await assert.rejects(
    createManualMatch(f.workspaceId, "reviewer", { ...input, fee: 1 }),
    /remaining unallocated balance/,
  );
  await assert.rejects(
    createManualMatch(f.workspaceId, "reviewer", {
      ...input,
      invoiceAmount: 9000,
    }),
    /must equal/,
  );
  await assert.rejects(
    createManualMatch(f.workspaceId, "reviewer", {
      ...input,
      exchangeRate: 0.9,
    }),
    /same-currency allocation/,
  );
  assert.equal(
    await db.reconciliationMatch.count({
      where: { workspaceId: f.workspaceId },
    }),
    0,
  );
  assert.equal(
    await db.auditLog.count({ where: { workspaceId: f.workspaceId } }),
    0,
  );
});

test("anomaly scans are explainable, currency-separated and idempotent", async (t) => {
  const f = await fixture(t, {
    largeAmount: 20_000,
    frequencyThreshold: 4,
    duplicateDays: 1,
    unusualTiming: false,
  });
  for (let index = 0; index < 5; index++)
    await f.transaction({ amount: 10_000, reference: `ORDER-${index}` });
  const outlier = await f.transaction({
    amount: 500_000,
    recipient: "Large Purchase Vendor",
  });
  await f.transaction({ amount: 2_000_000, currency: "USD" });
  await f.invoice({ number: "DUP-1" });
  await f.invoice({
    number: "DUP-1",
    subtotal: 10_000,
    tax: 1000,
    total: 10_000,
  });
  const first = await detectAnomalies(f.workspaceId);
  for (const category of [
    "Duplicate payment",
    "Large payment",
    "Unusual amount",
    "Frequent payments",
    "Missing supporting invoice",
    "Duplicate invoice",
    "Invoice amount mismatch",
  ])
    assert.ok(
      first.some((finding) => finding.category === category),
      category,
    );
  assert.equal(
    first.some((finding) => finding.category === "Unusual timing"),
    false,
  );
  const relative = first.find(
    (finding) =>
      finding.transactionId === outlier.id &&
      finding.category === "Unusual amount",
  );
  assert.ok(relative);
  assert.equal((relative.evidence as { sampleSize: number }).sampleSize, 6);
  await db.anomalyFinding.update({
    where: { id: relative.id, workspaceId: f.workspaceId },
    data: { status: "Dismissed" },
  });
  const repeated = await detectAnomalies(f.workspaceId);
  assert.equal(repeated.length, first.length);
  assert.equal(
    repeated.find((finding) => finding.id === relative.id)?.status,
    "Dismissed",
  );
  assert.ok(
    repeated.every(
      (finding) => finding.explanation && finding.nextStep && finding.evidence,
    ),
  );
});

test("stored reports include inclusive period rows and actual single-currency totals", async (t) => {
  const f = await fixture(t);
  await f.transaction({ amount: 6000, date: new Date("2026-11-30T23:59:59Z") });
  await f.transaction({
    amount: 10_000,
    direction: "Incoming",
    date: new Date("2026-11-01T00:00:00Z"),
  });
  await f.transaction({ amount: 999_999, currency: "USD" });
  await f.transaction({ amount: 999_999, status: "Failed" });
  await f.transaction({
    amount: 999_999,
    date: new Date("2026-12-01T00:00:00Z"),
  });
  const report = await generateReport(f.workspaceId, {
    type: "Expenses",
    start: "2026-11-01",
    end: "2026-11-30",
    currency: "EUR",
  });
  const data = report.data as {
    summary: { incoming: number; outgoing: number; netCashFlow: number };
    rows: Array<{ amount: number; currency: string }>;
    balanceBasis: string;
  };
  assert.equal(data.summary.incoming, 10_000);
  assert.equal(data.summary.outgoing, 6000);
  assert.equal(data.summary.netCashFlow, 4000);
  assert.equal(data.rows.length, 1);
  assert.equal(data.rows[0].amount, 6000);
  assert.equal(data.rows[0].currency, "EUR");
  assert.match(data.balanceBasis, /current at report generation/);
  assert.ok(
    await db.financialReport.findFirst({
      where: { id: report.id, workspaceId: f.workspaceId },
    }),
  );
  await assert.rejects(
    generateReport(f.workspaceId, {
      type: "Transactions",
      start: "2026-02-30",
      end: "2026-03-01",
      currency: "EUR",
    }),
    /not a valid date/,
  );
  await assert.rejects(
    generateReport(f.workspaceId, {
      type: "Transactions",
      start: "2026-12-01",
      end: "2026-11-30",
      currency: "EUR",
    }),
    /on or before/,
  );
});
