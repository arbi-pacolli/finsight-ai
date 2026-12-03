import assert from "node:assert/strict";
import { promises as fs } from "node:fs";
import { execFileSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import path from "node:path";
import ExcelJS from "exceljs";
import JSZip from "jszip";
import { jsPDF } from "jspdf";
import { db } from "../src/lib/db";
import {
  processUpload,
  readOriginal,
  updateInvoice,
} from "../src/lib/documents";

(async () => {
  const workspace = await db.workspace.create({
    data: { name: "Document integration " + randomUUID() },
  });
  const other = await db.workspace.create({
    data: { name: "Isolated document outsider" },
  });
  const scratch = await fs.mkdtemp(path.resolve(".data/document-fixtures-"));
  process.env.XLS_PYTHON ||= path.resolve(".venv/bin/python");
  process.env.OPENAI_API_KEY = ""; // This verifies deterministic extraction without external API calls.
  process.env.STORAGE_DIR = path.join(scratch, "private");
  const header = [
    "date",
    "sender",
    "recipient",
    "amount",
    "currency",
    "direction",
    "description",
    "reference",
    "opening_balance",
    "closing_balance",
    "account_number",
  ];
  const row = [
    "2026-01-02",
    "Customer",
    "Company",
    "120.00",
    "EUR",
    "incoming",
    "Invoice payment",
    "INV-1",
    "1000.00",
    "1120.00",
    "LT123",
  ];
  const invoiceText =
    "Invoice Number: TEST-001\nInvoice date: 2026-01-02\nDue date: 2026-02-02\nSupplier: Example Supplier\nCustomer: Acme\nCurrency: EUR\nWork | 2 | 50.00 | 20% | 100.00\nSubtotal: EUR 100.00\nVAT (20%): EUR 20.00\nTotal: EUR 120.00";
  async function upload(
    name: string,
    bytes: Buffer | Uint8Array,
    kind: string,
    type = "application/octet-stream",
  ) {
    const doc = await processUpload(
      workspace.id,
      "probe-user",
      new File([new Uint8Array(bytes)], name, { type }),
      kind,
    );
    console.log(
      JSON.stringify({
        name,
        status: doc.status,
        error: doc.error,
        extraction: doc.extraction,
      }),
    );
    assert.notEqual(doc.status, "Failed");
    const original = await readOriginal(workspace.id, doc.id);
    assert.equal(Buffer.compare(original.bytes, Buffer.from(bytes)), 0);
    await assert.rejects(readOriginal(other.id, doc.id), /not found/);
    return doc;
  }
  try {
    const csv = Buffer.from(header.join(",") + "\n" + row.join(","));
    await upload("statement.csv", csv, "statement");
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet("Account");
    sheet.addRows([header, row]);
    await upload(
      "statement.xlsx",
      Buffer.from(await workbook.xlsx.writeBuffer()),
      "statement",
    );
    const zip = new JSZip();
    zip.file(
      "[Content_Types].xml",
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>',
    );
    zip.file(
      "_rels/.rels",
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/></Relationships>',
    );
    zip.file(
      "word/document.xml",
      '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
        invoiceText
          .split("\n")
          .map((line) => "<w:p><w:r><w:t>" + line + "</w:t></w:r></w:p>")
          .join("") +
        "</w:body></w:document>",
    );
    await upload(
      "invoice.docx",
      await zip.generateAsync({ type: "nodebuffer" }),
      "invoice",
    );
    const pdf = new jsPDF();
    pdf.setFont("courier");
    pdf.setFontSize(11);
    pdf.text(invoiceText, 15, 20);
    const pdfBytes = Buffer.from(pdf.output("arraybuffer"));
    const pdfDoc = await upload("invoice.pdf", pdfBytes, "invoice");
    const invoice = await db.invoice.findFirstOrThrow({
      where: { workspaceId: workspace.id, documentId: pdfDoc.id },
    });
    assert.equal(invoice.total, 12000);
    assert.equal(invoice.tax, 2000);
    await assert.rejects(
      updateInvoice(other.id, "probe-user", invoice.id, {
        supplier: "Intruder",
      }),
      /not found/,
    );
    const approved = await updateInvoice(
      workspace.id,
      "probe-user",
      invoice.id,
      { status: "Approved" },
    );
    assert.equal(approved.status, "Approved");
    await assert.rejects(
      updateInvoice(workspace.id, "probe-user", invoice.id, { total: 12001 }),
      /Subtotal/,
    );
    await fs.writeFile(path.join(scratch, "invoice.pdf"), pdfBytes);
    execFileSync("pdftoppm", [
      "-f",
      "1",
      "-l",
      "1",
      "-singlefile",
      "-scale-to",
      "1600",
      "-png",
      path.join(scratch, "invoice.pdf"),
      path.join(scratch, "invoice"),
    ]);
    const png = await fs.readFile(path.join(scratch, "invoice.png"));
    await upload("invoice.png", png, "invoice");
    const scanned = new jsPDF();
    scanned.addImage(png.toString("base64"), "PNG", 0, 0, 210, 297);
    await upload(
      "scanned.pdf",
      Buffer.from(scanned.output("arraybuffer")),
      "invoice",
    );
    execFileSync("pdftoppm", [
      "-f",
      "1",
      "-l",
      "1",
      "-singlefile",
      "-scale-to",
      "1600",
      "-jpeg",
      path.join(scratch, "invoice.pdf"),
      path.join(scratch, "invoice"),
    ]);
    await upload(
      "invoice.jpg",
      await fs.readFile(path.join(scratch, "invoice.jpg")),
      "invoice",
    );
    const statementPdf = new jsPDF({ orientation: "landscape" });
    statementPdf.setFont("courier");
    statementPdf.setFontSize(9);
    statementPdf.text(
      "Opening balance: 1000.00\nClosing balance: 1120.00\nDate           Sender       Recipient    Amount     Currency    Direction\n2026-01-02     Customer     Company      120.00     EUR         incoming",
      10,
      20,
    );
    const statement = await upload(
      "statement.pdf",
      Buffer.from(statementPdf.output("arraybuffer")),
      "statement",
    );
    assert.equal(
      await db.transaction.count({
        where: { workspaceId: workspace.id, documentId: statement.id },
      }),
      1,
    );
    execFileSync(process.env.XLS_PYTHON, [
      "-c",
      `import xlwt\nb=xlwt.Workbook();s=b.add_sheet('Account')\nrows=${JSON.stringify([header, row])}\nfor ri,row in enumerate(rows):\n for ci,v in enumerate(row):s.write(ri,ci,v)\nb.save(${JSON.stringify(path.join(scratch, "statement.xls"))})`,
    ]);
    await upload(
      "statement.xls",
      await fs.readFile(path.join(scratch, "statement.xls")),
      "statement",
    );
    console.log(
      JSON.stringify({
        verified: true,
        formats: 8,
        optionalOpenAI: "not exercised",
        chunks: await db.documentChunk.count({
          where: { document: { workspaceId: workspace.id } },
        }),
        audits: await db.auditLog.count({
          where: { workspaceId: workspace.id },
        }),
      }),
    );
  } finally {
    await db.workspace.deleteMany({
      where: { id: { in: [workspace.id, other.id] } },
    });
    await fs.rm(scratch, { recursive: true, force: true });
    await db.$disconnect();
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
