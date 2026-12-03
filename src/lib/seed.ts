import { db } from "./db";
import { randomUUID, createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { jsPDF } from "jspdf";
import { money } from "./utils";
import { workspaceStorageDir } from "./storage";

export async function createDemo() {
  const user = await db.user.create({
    data: {
      name: "Alex Morgan",
      email: `demo-${randomUUID()}@finsight.invalid`,
      isDemo: true,
    },
  });
  const workspace = await db.workspace.create({
    data: {
      name: "Northstar Studio",
      isDemo: true,
      currency: "EUR",
      settings: {
        largeAmount: 500000,
        duplicateDays: 3,
        frequencyThreshold: 4,
        notifications: true,
      },
      memberships: { create: { userId: user.id, role: "ADMIN" } },
    },
  });
  try {
    await seedWorkspace(workspace.id, user.id);
    return { user, workspace };
  } catch (e) {
    await db.workspace.delete({ where: { id: workspace.id } });
    await db.user.delete({ where: { id: user.id } });
    throw e;
  }
}
async function seedWorkspace(workspaceId: string, userId: string) {
  const now = new Date();
  const suppliers = [
    "Linear Labs",
    "Cloudhaven Hosting",
    "Folio Design Co.",
    "Nordic Office",
    "Meridian Consulting",
    "Atlas Software",
    "Studio Supply",
    "Harbor Workspace",
  ];
  const categories = [
    "Software",
    "Cloud services",
    "Professional services",
    "Office supplies",
    "Consulting",
    "Software",
    "Equipment",
    "Rent",
  ];
  const root = await workspaceStorageDir(workspaceId);
  await mkdir(root, { recursive: true, mode: 0o700 });
  const invoiceIds: string[] = [];
  const dates: Date[] = [];
  const totals: number[] = [];
  for (let i = 0; i < 24; i++) {
    const date = new Date(
      Date.UTC(
        now.getUTCFullYear(),
        now.getUTCMonth() - Math.floor(i / 8),
        Math.min(3 + (i % 8) * 3, 27),
      ),
    );
    if (date > now) date.setUTCMonth(date.getUTCMonth() - 1);
    const dueDate = new Date(date);
    dueDate.setUTCDate(dueDate.getUTCDate() + 30);
    const subtotal =
      [12900, 24800, 85000, 17500, 120000, 6900, 43000, 180000][i % 8] +
      Math.floor(i / 8) * 1000;
    const tax = Math.round(subtotal * 0.2);
    const total = subtotal + tax;
    totals.push(total);
    dates.push(date);
    const number = `INV-${now.getUTCFullYear()}-${String(i + 1).padStart(3, "0")}`;
    const text = `FICTIONAL DEMO INVOICE\nInvoice number: ${number}\nInvoice date: ${date.toISOString().slice(0, 10)}\nDue date: ${dueDate.toISOString().slice(0, 10)}\nSupplier: ${suppliers[i % 8]}\nCustomer: Northstar Studio\nCurrency: EUR\nSubtotal: ${(subtotal / 100).toFixed(2)}\nTax: ${(tax / 100).toFixed(2)}\nTotal: ${(total / 100).toFixed(2)}\nPayment reference: ${number}\nServices: ${categories[i % 8]}`;
    const pdf = new jsPDF();
    pdf.setFontSize(20);
    pdf.text("FICTIONAL DEMO INVOICE", 20, 25);
    pdf.setFontSize(11);
    pdf.text(text.split("\n").slice(1), 20, 45);
    const bytes = Buffer.from(pdf.output("arraybuffer"));
    const storagePath = path.join(root, `${randomUUID()}.pdf`);
    await writeFile(storagePath, bytes, { mode: 0o600 });
    const document = await db.document.create({
      data: {
        workspaceId,
        name: `${number}.pdf`,
        mimeType: "application/pdf",
        size: bytes.length,
        storagePath,
        checksum: createHash("sha256").update(bytes).digest("hex"),
        kind: "invoice",
        status: "Completed",
        folder: "Invoices",
        extractedText: text,
        extraction: {
          demo: true,
          notice: "Fictional, pre-verified sample record",
        },
        chunks: { create: { position: 0, content: text } },
      },
    });
    const invoice = await db.invoice.create({
      data: {
        workspaceId,
        documentId: document.id,
        number,
        date,
        dueDate,
        supplier: suppliers[i % 8],
        supplierAddress: "Sample business address",
        customer: "Northstar Studio",
        customerAddress: "Sample customer address",
        currency: "EUR",
        subtotal,
        tax,
        total,
        paymentInfo: `Bank transfer, reference ${number}`,
        status:
          i < 15
            ? "Paid"
            : i < 18
              ? "Partially Paid"
              : dueDate < now
                ? "Overdue"
                : "Approved",
        confidence: 1,
        items: {
          create: {
            description: `Monthly ${categories[i % 8].toLowerCase()}`,
            quantity: 1,
            unitPrice: subtotal,
            taxRate: 20,
            total: subtotal,
          },
        },
      },
    });
    invoiceIds.push(invoice.id);
  }
  const txs = [];
  for (let i = 0; i < 132; i++) {
    const invoiceIndex = i < 24 ? i : -1;
    const date =
      invoiceIndex >= 0
        ? new Date(dates[i])
        : new Date(
            Date.UTC(
              now.getUTCFullYear(),
              now.getUTCMonth() - Math.floor((i - 24) / 18),
              1 + ((i * 7) % 27),
            ),
          );
    if (date > now) date.setUTCMonth(date.getUTCMonth() - 1);
    const incoming = i >= 24 && i % 3 === 0;
    const party = incoming
      ? ["Acme Partners", "Summit Digital", "Brightline Agency"][i % 3]
      : suppliers[i % 8];
    const currency = i > 115 && i % 4 === 0 ? "USD" : "EUR";
    const amount =
      invoiceIndex >= 0
        ? i >= 15 && i < 18
          ? Math.floor(totals[i] / 2)
          : totals[i]
        : incoming
          ? 320000 + (i % 7) * 114500
          : i === 40
            ? 1425000
            : 9900 + ((i * 1371) % 140000);
    const tx = await db.transaction.create({
      data: {
        workspaceId,
        externalId: `TXN-${String(i + 1).padStart(5, "0")}`,
        date,
        sender: incoming ? party : "Northstar Studio",
        recipient: incoming ? "Northstar Studio" : party,
        amount,
        currency,
        direction: incoming ? "incoming" : "outgoing",
        description:
          invoiceIndex >= 0
            ? `Payment ${`INV-${now.getUTCFullYear()}-${String(i + 1).padStart(3, "0")}`}`
            : incoming
              ? "Client project payment"
              : `${categories[i % 8]} subscription and services`,
        reference:
          invoiceIndex >= 0
            ? `INV-${now.getUTCFullYear()}-${String(i + 1).padStart(3, "0")}`
            : `NS-${i + 1000}`,
        paymentMethod: i % 5 === 0 ? "Card" : "Bank transfer",
        category: incoming ? "Client revenue" : categories[i % 8],
        status: "Completed",
      },
    });
    txs.push(tx);
    if (i < 18)
      await db.reconciliationMatch.create({
        data: {
          workspaceId,
          transactionId: tx.id,
          invoiceId: invoiceIds[i],
          amount,
          invoiceAmount: amount,
          confidence: 1,
          criteria: [
            "Exact invoice reference",
            "Same currency",
            "Matching supplier",
          ],
          explanation:
            "Fictional sample reconciliation approved as part of demo setup.",
          status: "Approved",
          approvedBy: userId,
        },
      });
  }
  // Deliberate duplicate and frequency examples for investigation, not fraud verdicts.
  const duplicate = txs[30];
  await db.transaction.create({
    data: {
      workspaceId,
      externalId: "TXN-DUP-001",
      date: duplicate.date,
      sender: duplicate.sender,
      recipient: duplicate.recipient,
      amount: duplicate.amount,
      currency: duplicate.currency,
      direction: duplicate.direction,
      description: duplicate.description,
      reference: duplicate.reference,
      category: duplicate.category,
      status: "Completed",
    },
  });
  for (let m = 0; m < 3; m++) {
    const subset = txs.filter(
      (t) =>
        t.currency === "EUR" &&
        t.date.getUTCMonth() === (now.getUTCMonth() - m + 12) % 12,
    );
    if (!subset.length) continue;
    const openingBalance = 2400000;
    const closingBalance =
      openingBalance +
      subset.reduce(
        (a, t) => a + (t.direction === "incoming" ? t.amount : -t.amount),
        0,
      );
    const csv =
      "date,sender,recipient,amount,currency,direction,description,reference,category,opening_balance,closing_balance\n" +
      subset
        .map((t) =>
          [
            t.date.toISOString().slice(0, 10),
            t.sender,
            t.recipient,
            (t.amount / 100).toFixed(2),
            t.currency,
            t.direction,
            t.description,
            t.reference,
            t.category,
            (openingBalance / 100).toFixed(2),
            (closingBalance / 100).toFixed(2),
          ]
            .map((v) => `"${String(v).replaceAll('"', '""')}"`)
            .join(","),
        )
        .join("\n");
    const bytes = Buffer.from(csv);
    const storagePath = path.join(root, `${randomUUID()}.csv`);
    await writeFile(storagePath, bytes, { mode: 0o600 });
    const name = `Demo statement ${now.getUTCFullYear()}-${String(((now.getUTCMonth() - m + 12) % 12) + 1).padStart(2, "0")}.csv`;
    const document = await db.document.create({
      data: {
        workspaceId,
        name,
        mimeType: "text/csv",
        size: bytes.length,
        storagePath,
        checksum: createHash("sha256").update(bytes).digest("hex"),
        kind: "statement",
        status: "Completed",
        folder: "Statements",
        extractedText: csv,
        extraction: { demo: true, rows: subset.length },
        chunks: { create: { position: 0, content: csv.slice(0, 12000) } },
      },
    });
    const statement = await db.bankStatement.create({
      data: {
        workspaceId,
        documentId: document.id,
        accountName: "Northstar business account (fictional)",
        accountNumber: "DEMO-ACCOUNT-001",
        periodStart: new Date(Math.min(...subset.map((t) => t.date.getTime()))),
        periodEnd: new Date(Math.max(...subset.map((t) => t.date.getTime()))),
        currency: "EUR",
        openingBalance,
        closingBalance,
        validation: {
          balanced: true,
          difference: 0,
          notice: "Verified against fictional sample transactions",
        },
      },
    });
    await db.transaction.updateMany({
      where: { id: { in: subset.map((t) => t.id) }, workspaceId },
      data: { statementId: statement.id, documentId: document.id },
    });
  }
  const summary = await db.transaction.aggregate({
    where: { workspaceId, currency: "EUR", direction: "outgoing" },
    _sum: { amount: true },
  });
  await db.conversation.create({
    data: {
      workspaceId,
      title: "Getting to know your finances",
      messages: {
        create: [
          { role: "user", content: "What can I explore in this workspace?" },
          {
            role: "assistant",
            content: `This workspace contains **fictional demo records**. Calculated EUR outgoings currently total **${money(summary._sum.amount || 0)}**. You can inspect transactions, review invoices, approve potential matches, and investigate explainable findings.\n\nAsk a question to run a fresh calculation against your current records.`,
            metadata: {
              engine: "demo-seed",
              tools: ["calculate_transaction_statistics"],
            },
          },
        ],
      },
    },
  });
  await db.conversation.create({
    data: {
      workspaceId,
      title: "Invoice review checklist",
      messages: {
        create: [
          { role: "user", content: "How should I review an invoice?" },
          {
            role: "assistant",
            content:
              "Compare the extracted invoice number, supplier, dates, currency, totals, and line items with the original document. Review warnings before approving. Matching suggestions require your confirmation.",
            metadata: { engine: "demo-seed", tools: [] },
          },
        ],
      },
    },
  });
  await db.auditLog.create({
    data: {
      workspaceId,
      userId,
      action: "Demo workspace created",
      entityType: "Workspace",
      entityId: workspaceId,
      after: { fictional: true, transactions: 133, invoices: 24 },
    },
  });
}
