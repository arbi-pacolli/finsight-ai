import assert from "node:assert/strict";
import test, { after } from "node:test";
import { createHash, randomUUID } from "node:crypto";
import { promises as fs } from "node:fs";
import path from "node:path";
import { jsPDF } from "jspdf";
import { db } from "../src/lib/db";
import { workspaceStorageDir } from "../src/lib/storage";
import {
  chunkText,
  extractInvoice,
  parseCsv,
  parseDate,
  parseStatement,
  parseStatementText,
  renderPdfPreview,
  validateInvoiceEdit,
  validateUpload,
} from "../src/lib/documents";

after(async () => {
  await db.$disconnect();
});

const csv = `date,sender,recipient,amount,currency,direction,description,reference,opening_balance,closing_balance,account_number
2026-01-02,Customer,Company,120.00,EUR,incoming,Invoice payment,INV-1,1000.00,1070.00,LT123
2026-01-03,Company,Vendor,50.00,EUR,outgoing,Office supplies,BILL-1,,,LT123`;

test("CSV fixture imports exact cents and verifies opening plus movements equals closing", () => {
  const result = parseStatement(parseCsv(csv));
  assert.deepEqual(
    result.transactions.map((row) => row.amount),
    [12000, 5000],
  );
  assert.equal(result.transactions[1].direction, "outgoing");
  assert.equal(result.openingBalance, 100000);
  assert.equal(result.closingBalance, 107000);
  assert.equal(result.balanceVerified, true);
  assert.deepEqual(result.issues, []);
});

test("malformed dates and monetary amounts are rejected without losing the visible partial state", () => {
  const result = parseStatement(
    parseCsv(csv.replace("2026-01-03", "2026-02-30")),
  );
  assert.equal(result.transactions.length, 1);
  assert.equal(result.rejectedRows, 1);
  assert.equal(result.balanceVerified, false);
  assert.ok(
    result.issues.some(
      (issue) => issue.row === 3 && issue.message.includes("Invalid calendar"),
    ),
  );
  const amount = parseStatement(parseCsv(csv.replace("50.00", "50.001")));
  assert.equal(amount.rejectedRows, 1);
  assert.ok(
    amount.issues.some((issue) => issue.message.includes("decimal places")),
  );
});

test("mixed currencies, ambiguous dates, malformed CSV, and conflicting balances fail explicitly", () => {
  assert.throws(
    () => parseStatement(parseCsv(csv.replace("50.00,EUR", "50.00,USD"))),
    /exactly one currency/,
  );
  assert.throws(() => parseDate("03/04/2026"), /unambiguous/);
  assert.throws(() => parseDate("2026-02-29"), /Invalid calendar/);
  assert.equal(
    parseDate("2024-02-29").toISOString(),
    "2024-02-29T00:00:00.000Z",
  );
  assert.throws(() => parseCsv("date,date\n1,2"), /unique/);
  assert.throws(
    () => parseCsv('date,sender\n"unterminated'),
    /CSV parsing failed/,
  );
  assert.throws(
    () => parseStatement(parseCsv(csv.replace("BILL-1,,,", "BILL-1,999.00,,"))),
    /Conflicting/,
  );
});

test("negative outgoing normalizes magnitude but contradictory incoming sign is rejected", () => {
  assert.equal(
    parseStatement(parseCsv(csv.replace("50.00", "-50.00"))).transactions[1]
      .amount,
    5000,
  );
  const result = parseStatement(parseCsv(csv.replace("120.00", "-120.00")));
  assert.equal(result.rejectedRows, 1);
  assert.ok(
    result.issues.some((issue) => issue.message.includes("contradicts")),
  );
});

test("labeled PDF statement text imports only aligned rows and reports ambiguous lines", () => {
  const table = parseStatementText(`Opening balance: 1000.00
Closing balance: 1120.00
Date           Sender       Recipient    Amount     Currency    Direction
2026-01-02     Customer     Company      120.00     EUR         incoming
2026-01-03 missing columns`);
  assert.ok(table);
  const statement = parseStatement(table.rows);
  assert.equal(statement.transactions.length, 1);
  assert.equal(statement.transactions[0].amount, 12000);
  assert.equal(statement.balanceVerified, true);
  assert.ok(
    table.issues.some((issue) => issue.message.includes("not imported")),
  );
  assert.equal(
    parseStatementText("Please send 500 EUR to the supplier tomorrow."),
    null,
  );
});

test("invoice text extracts documented fields and net line items without changing amounts", () => {
  const invoice = extractInvoice(`Invoice Number: INV-2026-42
Invoice date: 2026-01-02
Due date: 2026-02-02
Supplier: Acme Services
Customer: Example Company
Currency: EUR
Consulting | 2 | 50.00 | 20% | 100.00
Subtotal: EUR 100.00
VAT (20%): EUR 20.00
Total: EUR 120.00`);
  assert.equal(invoice.number, "INV-2026-42");
  assert.equal(invoice.supplier, "Acme Services");
  assert.equal(invoice.date?.toISOString(), "2026-01-02T00:00:00.000Z");
  assert.equal(invoice.dueDate?.toISOString(), "2026-02-02T00:00:00.000Z");
  assert.deepEqual(
    [invoice.subtotal, invoice.tax, invoice.total],
    [10000, 2000, 12000],
  );
  assert.deepEqual(invoice.items, [
    {
      description: "Consulting",
      quantity: 2,
      unitPrice: 5000,
      taxRate: 20,
      total: 10000,
    },
  ]);
  assert.deepEqual(invoice.validation, [
    "Automatic extraction requires review against the original invoice.",
  ]);
  assert.ok(invoice.confidence <= 0.65);
});

test("invoice missing and inconsistent fields remain visible instead of invented corrections", () => {
  const invoice = extractInvoice(
    "Supplier: Vendor\nSubtotal: 100.00\nTax: 20.00\nTotal: 125.00",
  );
  assert.equal(invoice.total, 12500);
  assert.equal(invoice.date, null);
  assert.ok(
    invoice.validation.some((issue) => issue.includes("does not equal")),
  );
  assert.ok(
    invoice.validation.some((issue) => issue.includes("workspace placeholder")),
  );
  assert.ok(
    invoice.validation.some((issue) => issue.includes("Invoice number")),
  );
});

test("invoice tax identifier is not confused with the tax amount", () => {
  const invoice = extractInvoice(
    "Supplier: Vendor\nVAT ID: LT123456\nSubtotal: EUR 100.00\nVAT: EUR 20.00\nTotal: EUR 120.00",
  );
  assert.equal(invoice.taxId, "LT123456");
  assert.equal(invoice.tax, 2000);
});

test("uploads enforce MIME, signatures, size, encoding, and decompression safety", () => {
  assert.equal(
    validateUpload("statement.csv", "text/csv", Buffer.from(csv)).mimeType,
    "text/csv",
  );
  assert.throws(
    () => validateUpload("fake.pdf", "application/pdf", Buffer.from(csv)),
    /signature/,
  );
  assert.throws(
    () => validateUpload("file.csv", "image/png", Buffer.from(csv)),
    /MIME/,
  );
  assert.throws(
    () => validateUpload("file.csv", "text/csv", Buffer.from([0xff, 0xff])),
    /UTF-8/,
  );
  assert.throws(
    () =>
      validateUpload(
        "file.csv",
        "text/csv",
        Buffer.alloc(15 * 1024 * 1024 + 1),
      ),
    /15 MB/,
  );
  assert.throws(
    () => validateUpload("file.xlsx", "", Buffer.from("PK\x03\x04")),
    /Office archive/,
  );
  assert.throws(
    () => validateUpload("file.html", "", Buffer.from("<script>")),
    /Supported files/,
  );
});

test("invoice edit parser requires integer minor units and rejects injected ownership or status", () => {
  assert.deepEqual(
    validateInvoiceEdit({ total: 12500, status: "Pending Review" }),
    { total: 12500, status: "Pending Review" },
  );
  assert.throws(
    () => validateInvoiceEdit({ workspaceId: "other" }),
    /unsupported/,
  );
  assert.throws(() => validateInvoiceEdit({ total: 12.5 }), /integer/);
  assert.throws(() => validateInvoiceEdit({ currency: "AAA" }), /currency/);
  assert.throws(
    () => validateInvoiceEdit({ status: "Automatically Paid" }),
    /status/,
  );
  assert.throws(() => validateInvoiceEdit({ date: "2026-02-30" }), /calendar/);
  assert.throws(
    () =>
      validateInvoiceEdit({
        items: [
          {
            description: "Work",
            quantity: -1,
            unitPrice: 500,
            taxRate: 20,
            total: 500,
          },
        ],
      }),
    /quantity/,
  );
});

test("retrieval chunks retain complete source text with bounded overlapping context", () => {
  const text = "a".repeat(10_000) + "last source evidence";
  const chunks = chunkText(text);
  assert.ok(chunks.every((chunk) => chunk.length <= 4_000));
  assert.ok(chunks.at(-1)?.endsWith("last source evidence"));
  assert.deepEqual(chunkText(""), []);
});

test(
  "PDF preview renders only the known first page, retains originals, and rejects foreign or invalid documents",
  {
    skip:
      process.platform === "win32"
        ? "Requires Linux prlimit and Poppler; run in Linux or WSL2."
        : false,
  },
  async (t) => {
    const workspace = await db.workspace.create({
      data: { name: `PDF preview fixture ${randomUUID()}` },
    });
    const storage = await workspaceStorageDir(workspace.id);
    t.after(async () => {
      await db.workspace.delete({ where: { id: workspace.id } });
      await fs.rm(storage, { recursive: true, force: true });
    });
    const save = async (
      name: string,
      bytes: Buffer,
      mimeType = "application/pdf",
    ) => {
      const storagePath = path.join(
        storage,
        `${randomUUID()}${path.extname(name)}`,
      );
      await fs.writeFile(storagePath, bytes, { mode: 0o600 });
      return db.document.create({
        data: {
          workspaceId: workspace.id,
          name,
          mimeType,
          size: bytes.length,
          storagePath,
          checksum: createHash("sha256").update(bytes).digest("hex"),
          status: "Completed",
        },
      });
    };
    const pdf = new jsPDF();
    pdf.text("Known first page: INV-2026-42, EUR 120.00", 20, 30);
    const onePage = await save(
      "one-page.pdf",
      Buffer.from(pdf.output("arraybuffer")),
    );
    pdf.addPage("a4", "landscape");
    pdf.text("Second page must not appear in the preview", 20, 30);
    const twoPageBytes = Buffer.from(pdf.output("arraybuffer"));
    const twoPage = await save("two-pages.pdf", twoPageBytes);
    const firstPreview = await renderPdfPreview(workspace.id, onePage.id);
    const secondPreview = await renderPdfPreview(workspace.id, twoPage.id);
    assert.deepEqual(
      firstPreview.subarray(0, 8),
      Buffer.from("89504e470d0a1a0a", "hex"),
    );
    assert.deepEqual(
      secondPreview,
      firstPreview,
      "Adding a second PDF page must not change the first-page preview.",
    );
    const width = firstPreview.readUInt32BE(16);
    const height = firstPreview.readUInt32BE(20);
    assert.ok(width > 0 && width <= 1600 && height > width && height <= 1600);
    assert.deepEqual(await fs.readFile(twoPage.storagePath), twoPageBytes);
    await assert.rejects(
      renderPdfPreview(`other-${workspace.id}`, twoPage.id),
      /Document not found/,
    );
    const csvDocument = await save(
      "statement.csv",
      Buffer.from(csv),
      "text/csv",
    );
    await assert.rejects(
      renderPdfPreview(workspace.id, csvDocument.id),
      /only for valid PDF/,
    );
    const malformed = await save(
      "malformed.pdf",
      Buffer.from("%PDF-1.7\nthis is not a PDF object graph"),
    );
    await assert.rejects(
      renderPdfPreview(workspace.id, malformed.id),
      /could not read this file/,
    );
    assert.equal(
      (await fs.readdir(storage)).filter((name) => name.startsWith("preview-"))
        .length,
      0,
      "Preview scratch directories must be cleaned after success and failure.",
    );
  },
);
