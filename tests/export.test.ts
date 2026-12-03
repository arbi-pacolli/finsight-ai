import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { execFileSync } from "node:child_process";
import { after, test, type TestContext } from "node:test";
import ExcelJS from "exceljs";
import Papa from "papaparse";
import type { Prisma } from "@prisma/client";
import { db } from "../src/lib/db";
import { createManualMatch, generateReport } from "../src/lib/analysis";
import { exportRecords } from "../src/lib/export";

after(async () => {
  await db.$disconnect();
});
const params = (values: Record<string, string>) => new URLSearchParams(values);
async function csv(response: Response) {
  const parsed = Papa.parse<Record<string, string>>(await response.text(), {
    header: true,
    skipEmptyLines: true,
    delimiter: ",",
  });
  assert.deepEqual(parsed.errors, []);
  return parsed.data;
}
async function excel(response: Response) {
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await response.arrayBuffer());
  return workbook;
}
function sheetRows(sheet: ExcelJS.Worksheet) {
  const columns = (sheet.getRow(1).values as ExcelJS.CellValue[])
    .slice(1)
    .map(String);
  const rows: Record<string, ExcelJS.CellValue>[] = [];
  sheet.eachRow((row, number) => {
    if (number > 1)
      rows.push(
        Object.fromEntries(
          columns.map((column, index) => [
            column,
            row.getCell(index + 1).value,
          ]),
        ),
      );
  });
  return rows;
}
async function fixture(t: TestContext) {
  const workspace = await db.workspace.create({
    data: { name: `Export test ${randomUUID()}` },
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
        amount: 1250,
        currency: "EUR",
        direction: "Outgoing",
        description: "Office supplies",
        category: "Office",
        status: "Completed",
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
        subtotal: 12345,
        tax: 0,
        total: 12345,
        currency: "EUR",
        status: "Approved",
        ...overrides,
      },
    });
  return { workspaceId: workspace.id, transaction, invoice };
}

test("monthly CSV contains saved metadata, totals, all sections and original FX values", async (t) => {
  const f = await fixture(t);
  const transaction = await f.transaction({ amount: 6000 });
  const invoice = await f.invoice({ number: "SAVED-INVOICE" });
  const yenInvoice = await f.invoice({
    number: "JPY-INVOICE",
    currency: "JPY",
    subtotal: 10000,
    total: 10000,
  });
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: transaction.id,
    invoiceId: yenInvoice.id,
    amount: 6000,
    invoiceAmount: 10000,
    exchangeRate: 10000 / 60,
  });
  await db.anomalyFinding.create({
    data: {
      workspaceId: f.workspaceId,
      transactionId: transaction.id,
      fingerprint: "export-evidence",
      category: "Large payment",
      priority: "High",
      explanation: "Saved finding evidence",
      evidence: { amount: 6000 },
      nextStep: "Inspect the invoice",
    },
  });
  const report = await generateReport(f.workspaceId, {
    type: "Monthly financial",
    start: "2026-11-01",
    end: "2026-11-30",
    currency: "EUR",
  });
  await db.invoice.update({
    where: { id: invoice.id, workspaceId: f.workspaceId },
    data: { total: 99999 },
  });
  await db.transaction.update({
    where: { id: transaction.id, workspaceId: f.workspaceId },
    data: { amount: 99999 },
  });
  const rows = await csv(
    await exportRecords(
      f.workspaceId,
      params({
        type: "report",
        id: report.id,
        format: "csv",
        currency: "USD",
        start: "2030-01-01",
      }),
    ),
  );
  assert.deepEqual(
    [...new Set(rows.map((row) => row.Section))],
    [
      "Report details",
      "Summary",
      "Transactions",
      "Invoices",
      "Reconciliation",
      "Anomalies",
    ],
  );
  assert.equal(
    rows.find((row) => row.Field === "Period end")?.Value,
    "2026-11-30",
  );
  assert.match(
    rows.find((row) => row.Field === "Balance basis")?.Value || "",
    /current at report generation/,
  );
  assert.equal(
    rows.find((row) => row.Metric === "Invoice value")?.Value,
    "123.45",
  );
  assert.equal(
    rows.find((row) => row.Metric === "Net cash flow")?.Value,
    "-60",
  );
  assert.equal(
    rows.find((row) => row.Section === "Transactions")?.["Amount (EUR)"],
    "60",
  );
  assert.equal(
    rows.find((row) => row.Number === "SAVED-INVOICE")?.["Total (EUR)"],
    "123.45",
  );
  assert.equal(
    rows.find((row) => row.Section === "Reconciliation")?.[
      "Invoice amount (JPY)"
    ],
    "10000",
  );
  assert.equal(
    rows.find((row) => row.Section === "Anomalies")?.Explanation,
    "Saved finding evidence",
  );
  assert.deepEqual(
    (
      await db.financialReport.findFirstOrThrow({
        where: { id: report.id, workspaceId: f.workspaceId },
      })
    ).data,
    report.data,
  );
});

test("custom Excel has separate snapshot sheets with numeric money and currency labels", async (t) => {
  const f = await fixture(t);
  const transaction = await f.transaction({ amount: 6000 });
  const yenInvoice = await f.invoice({
    number: "JPY-EXCEL",
    currency: "JPY",
    subtotal: 10000,
    total: 10000,
  });
  await f.invoice({ number: "EUR-EXCEL", supplier: '=HYPERLINK("unsafe")' });
  await createManualMatch(f.workspaceId, "reviewer", {
    transactionId: transaction.id,
    invoiceId: yenInvoice.id,
    amount: 6000,
    invoiceAmount: 10000,
    exchangeRate: 10000 / 60,
  });
  const report = await generateReport(f.workspaceId, {
    type: "Custom",
    start: "2026-11-01",
    end: "2026-11-30",
    currency: "EUR",
  });
  const workbook = await excel(
    await exportRecords(
      f.workspaceId,
      params({ type: "report", id: report.id, format: "xlsx" }),
    ),
  );
  assert.deepEqual(
    workbook.worksheets.map((sheet) => sheet.name),
    [
      "Report details",
      "Summary",
      "Transactions",
      "Invoices",
      "Reconciliation",
      "Anomalies",
    ],
  );
  assert.equal(
    sheetRows(workbook.getWorksheet("Summary")!).find(
      (row) => row.Metric === "Outstanding value",
    )?.Value,
    123.45,
  );
  assert.equal(
    sheetRows(workbook.getWorksheet("Transactions")!)[0]["Amount (EUR)"],
    60,
  );
  assert.equal(
    sheetRows(workbook.getWorksheet("Reconciliation")!)[0][
      "Invoice amount (JPY)"
    ],
    10000,
  );
  assert.equal(
    sheetRows(workbook.getWorksheet("Reconciliation")!)[0]["Invoice currency"],
    "JPY",
  );
  assert.match(
    String(sheetRows(workbook.getWorksheet("Invoices")!)[0].Supplier),
    /^'=HYPERLINK/,
  );
  assert.equal(
    sheetRows(workbook.getWorksheet("Report details")!).find(
      (row) => row.Field === "Currency",
    )?.Value,
    "EUR",
  );
});

test("invoice-only monthly reports keep outstanding balances in CSV, Excel and PDF", async (t) => {
  const f = await fixture(t);
  await f.invoice({ number: "INVOICE-ONLY" });
  const report = await generateReport(f.workspaceId, {
    type: "Monthly financial",
    start: "2026-11-01",
    end: "2026-11-30",
    currency: "EUR",
  });
  const rows = await csv(
    await exportRecords(
      f.workspaceId,
      params({ type: "report", id: report.id, format: "csv" }),
    ),
  );
  assert.equal(
    rows.find((row) => row.Metric === "Outstanding value")?.Value,
    "123.45",
  );
  assert.equal(
    rows.find((row) => row.Section === "Invoices")?.Number,
    "INVOICE-ONLY",
  );
  const workbook = await excel(
    await exportRecords(
      f.workspaceId,
      params({ type: "report", id: report.id, format: "xlsx" }),
    ),
  );
  assert.equal(
    sheetRows(workbook.getWorksheet("Invoices")!)[0][
      "Outstanding amount (EUR)"
    ],
    123.45,
  );
  const response = await exportRecords(
    f.workspaceId,
    params({ type: "report", id: report.id, format: "pdf" }),
  );
  assert.equal(response.headers.get("Content-Type"), "application/pdf");
  const pdfText = execFileSync("pdftotext", ["-", "-"], {
    input: Buffer.from(await response.arrayBuffer()),
    encoding: "utf8",
    maxBuffer: 2_000_000,
  });
  assert.match(pdfText, /INVOICE-ONLY/);
  assert.match(pdfText, /123\.45/);
  assert.match(pdfText, /Summary/);
  assert.match(pdfText, /Balance basis/);
});

test("transaction exports exactly apply combined search, dates, status, direction, category, amount and sorting", async (t) => {
  const f = await fixture(t);
  const first = await f.transaction({
    externalId: "INCLUDED-LOW",
    amount: 1250,
    date: new Date("2026-11-01T00:00:00Z"),
  });
  const last = await f.transaction({
    externalId: "INCLUDED-HIGH",
    amount: 1500,
    date: new Date("2026-11-30T23:59:59.999Z"),
  });
  for (const override of [
    { direction: "Incoming" },
    { category: "Software" },
    { status: "Failed" },
    { currency: "USD" },
    { recipient: "Other Vendor" },
    { date: new Date("2026-10-31T23:59:59.999Z") },
    { date: new Date("2026-12-01T00:00:00Z") },
    { amount: 1249 },
    { amount: 1501 },
  ])
    await f.transaction(override);
  const rows = await csv(
    await exportRecords(
      f.workspaceId,
      params({
        type: "transactions",
        format: "csv",
        currency: "EUR",
        q: "SUPPLIES office",
        start: "2026-11-01",
        end: "2026-11-30",
        direction: "outgoing",
        category: "Office",
        status: "Completed",
        minAmount: "12.50",
        maxAmount: "15.00",
        sort: "largest",
      }),
    ),
  );
  assert.deepEqual(
    rows.map((row) => row.ID),
    [last.externalId, first.externalId],
  );
  assert.deepEqual(
    rows.map((row) => row["Amount (EUR)"]),
    ["15", "12.5"],
  );
  await f.transaction({
    currency: "JPY",
    amount: 1000,
    externalId: "JPY-PRECISION",
  });
  const yen = await csv(
    await exportRecords(
      f.workspaceId,
      params({ currency: "JPY", minAmount: "1000", maxAmount: "1000" }),
    ),
  );
  assert.equal(yen[0]["Amount (JPY)"], "1000");
  await assert.rejects(
    exportRecords(
      f.workspaceId,
      params({ currency: "EUR", minAmount: "12.501" }),
    ),
    /not a valid amount/,
  );
  await assert.rejects(
    exportRecords(f.workspaceId, params({ start: "2026-02-30" })),
    /Invalid start date/,
  );
});

test("invoice exports preserve all visible currencies and apply search and status", async (t) => {
  const f = await fixture(t);
  await f.invoice({ number: "EUR-ONE" });
  await f.invoice({
    number: "JPY-TWO",
    currency: "JPY",
    subtotal: 1000,
    total: 1000,
  });
  await f.invoice({ number: "PAID-HIDDEN", status: "Paid" });
  await f.invoice({ number: "OTHER-HIDDEN", supplier: "Other Company" });
  const rows = await csv(
    await exportRecords(
      f.workspaceId,
      params({
        type: "invoices",
        currency: "",
        q: "ACME SUPPLIES our business",
        status: "Approved",
      }),
    ),
  );
  assert.deepEqual(rows.map((row) => row.Number).sort(), [
    "EUR-ONE",
    "JPY-TWO",
  ]);
  assert.equal(
    rows.find((row) => row.Number === "EUR-ONE")?.["Total (EUR)"],
    "123.45",
  );
  assert.equal(
    rows.find((row) => row.Number === "JPY-TWO")?.["Total (JPY)"],
    "1000",
  );
});

test("report downloads reject foreign workspaces and type-specific reports retain summary and metadata", async (t) => {
  const own = await fixture(t);
  const foreign = await fixture(t);
  await own.invoice({ number: "SCOPED-INVOICE" });
  const report = await generateReport(own.workspaceId, {
    type: "Invoices",
    start: "2026-11-01",
    end: "2026-11-30",
    currency: "EUR",
  });
  await assert.rejects(
    exportRecords(
      foreign.workspaceId,
      params({ type: "report", id: report.id }),
    ),
    (error: unknown) => (error as { status: number }).status === 404,
  );
  const rows = await csv(
    await exportRecords(
      own.workspaceId,
      params({ type: "report", id: report.id }),
    ),
  );
  assert.deepEqual(
    [...new Set(rows.map((row) => row.Section))],
    ["Report details", "Summary", "Invoices"],
  );
  assert.equal(
    rows.find((row) => row.Section === "Invoices")?.Number,
    "SCOPED-INVOICE",
  );
});

test("oversized record scopes and saved reports fail visibly without truncation", async (t) => {
  const f = await fixture(t);
  const data = Array.from({ length: 10_001 }, (_, index) => ({
    workspaceId: f.workspaceId,
    externalId: `LIMIT-${index}`,
    date: new Date("2026-11-02T12:00:00Z"),
    sender: "Sender",
    recipient: "Recipient",
    amount: 100,
    currency: "EUR",
    direction: "Outgoing",
    description: "Export limit fixture",
  }));
  await db.transaction.createMany({ data });
  await assert.rejects(
    exportRecords(
      f.workspaceId,
      params({ type: "transactions", currency: "EUR", format: "csv" }),
    ),
    (error: unknown) => (error as { status: number }).status === 422,
  );
  await assert.rejects(
    exportRecords(
      f.workspaceId,
      params({ type: "transactions", currency: "EUR", q: "LIMIT-10000" }),
    ),
    /no incomplete export/,
  );
  const report = await db.financialReport.create({
    data: {
      workspaceId: f.workspaceId,
      title: "Large snapshot",
      type: "Transactions",
      currency: "EUR",
      startDate: new Date("2026-11-01"),
      endDate: new Date("2026-11-30"),
      data: {
        rows: data.map((row) => ({
          amount: row.amount,
          currency: row.currency,
        })),
      },
    },
  });
  await assert.rejects(
    exportRecords(
      f.workspaceId,
      params({ type: "report", id: report.id, format: "xlsx" }),
    ),
    /exceeds 10,000 rows/,
  );
  const empty = await csv(
    await exportRecords(
      f.workspaceId,
      params({ type: "transactions", currency: "USD" }),
    ),
  );
  assert.equal(empty.length, 0);
});
