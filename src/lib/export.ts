import ExcelJS from "exceljs";
import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import type { Prisma } from "@prisma/client";
import { db } from "./db";
import { HttpError } from "./auth";
import { decimals, toMinor } from "./utils";

type Row = Record<string, unknown>;
type Section = { name: string; rows: Row[] };
const MAX_ROWS = 10_000;
const monetary = new Set([
  "amount",
  "subtotal",
  "tax",
  "total",
  "fee",
  "bankAmount",
  "invoiceAmount",
  "outstandingAmount",
  "unallocatedAmount",
  "incoming",
  "outgoing",
  "netCashFlow",
  "invoiceValue",
  "outstandingValue",
  "allocatedBankAmount",
  "fees",
]);
const label = (value: string) =>
  value
    .replace(
      /([a-z])([A-Z])/g,
      (_match, left: string, right: string) => `${left} ${right.toLowerCase()}`,
    )
    .replace(/^./, (c) => c.toUpperCase());
const object = (value: unknown): Row =>
  value && typeof value === "object" && !Array.isArray(value)
    ? (value as Row)
    : {};
const records = (value: unknown): Row[] =>
  Array.isArray(value) ? value.map(object) : [];
const textCell = (value: unknown) =>
  typeof value === "object" && value !== null
    ? JSON.stringify(value)
    : String(value ?? "");
const safeCell = (value: unknown) => {
  const text = textCell(value);
  return /^[\s]*[=+@\-\t\r]/.test(text) ? `'${text}` : text;
};
const columnsFor = (rows: Row[]) => [
  ...new Set(rows.flatMap((row) => Object.keys(row))),
];

function enforceLimit(count: number) {
  if (count > MAX_ROWS)
    throw new HttpError(
      422,
      "This export exceeds 10,000 rows. Choose a narrower date range or filters; no incomplete export has been created.",
    );
}

function parseDate(value: string | null, field: string) {
  if (!value) return undefined;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new HttpError(400, `${field} must use YYYY-MM-DD.`);
  const date = new Date(`${value}T00:00:00.000Z`);
  if (
    !Number.isFinite(date.getTime()) ||
    date.toISOString().slice(0, 10) !== value
  )
    throw new HttpError(400, `Invalid ${field.toLowerCase()}.`);
  return date;
}

function currencyCode(value: string) {
  const currency = value.toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency))
    throw new HttpError(400, "Choose a three-letter currency code.");
  return currency;
}

function majorRows(rows: Row[], fallbackCurrency: string): Row[] {
  return rows.map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => {
        const currency = String(
          key === "invoiceAmount"
            ? row.invoiceCurrency || fallbackCurrency
            : row.currency || fallbackCurrency,
        );
        return monetary.has(key) && typeof value === "number"
          ? [`${label(key)} (${currency})`, value / 10 ** decimals(currency)]
          : [label(key), value];
      }),
    ),
  );
}

function reportSections(report: {
  title: string;
  type: string;
  currency: string;
  startDate: Date;
  endDate: Date;
  createdAt: Date;
  data: unknown;
}): Section[] {
  const data = object(report.data);
  const currency = report.currency;
  const summary = Object.keys(object(data.summary)).length
    ? object(data.summary)
    : object(data.totals);
  const sections: Section[] = [
    {
      name: "Report details",
      rows: [
        { Field: "Report", Value: report.title },
        { Field: "Type", Value: report.type },
        {
          Field: "Period start",
          Value: report.startDate.toISOString().slice(0, 10),
        },
        {
          Field: "Period end",
          Value: report.endDate.toISOString().slice(0, 10),
        },
        { Field: "Currency", Value: currency },
        {
          Field: "Snapshot generated (UTC)",
          Value: data.generatedAt || report.createdAt.toISOString(),
        },
        {
          Field: "Amount units",
          Value:
            "Major currency units; each amount column identifies its currency.",
        },
        {
          Field: "Period basis",
          Value:
            data.periodBasis ||
            "Stored report period; both endpoints inclusive.",
        },
        {
          Field: "Balance basis",
          Value:
            data.balanceBasis || "Balances as saved in this report snapshot.",
        },
      ],
    },
    {
      name: "Summary",
      rows: Object.entries(summary).map(([key, value]) => ({
        Metric: label(key),
        Value:
          monetary.has(key) && typeof value === "number"
            ? value / 10 ** decimals(currency)
            : value,
        Currency: monetary.has(key) ? currency : "",
        Unit: monetary.has(key)
          ? "Major currency units"
          : typeof value === "number"
            ? "Count"
            : "",
      })),
    },
  ];
  const add = (name: string, value: unknown) =>
    sections.push({ name, rows: majorRows(records(value), currency) });
  if (["Monthly financial", "Custom"].includes(report.type)) {
    add(
      "Transactions",
      Array.isArray(data.transactions) ? data.transactions : data.rows,
    );
    add("Invoices", data.invoices);
    add("Reconciliation", data.matches);
    add("Anomalies", data.findings);
  } else {
    const source = Array.isArray(data.rows)
      ? data.rows
      : report.type === "Invoices" || report.type === "Outstanding payments"
        ? data.invoices
        : report.type === "Reconciliation"
          ? data.matches
          : report.type === "Anomalies"
            ? data.findings
            : data.transactions;
    let rows = records(source);
    if (!Array.isArray(data.rows)) {
      if (report.type === "Expenses")
        rows = rows.filter(
          (row) => String(row.direction).toLowerCase() === "outgoing",
        );
      if (report.type === "Revenue")
        rows = rows.filter(
          (row) => String(row.direction).toLowerCase() === "incoming",
        );
      if (report.type === "Outstanding payments")
        rows = rows.filter(
          (row) =>
            typeof row.outstandingAmount === "number" &&
            row.outstandingAmount > 0,
        );
    }
    add(report.type, rows);
  }
  return sections;
}

export async function exportRecords(
  workspaceId: string,
  params: URLSearchParams,
) {
  const type = params.get("type") || "transactions";
  const format = params.get("format") || "csv";
  if (!["csv", "xlsx", "pdf"].includes(format))
    throw new HttpError(400, "Choose CSV, Excel or PDF.");
  const workspace = await db.workspace.findFirst({
    where: { id: workspaceId },
  });
  if (!workspace) throw new HttpError(404, "Workspace not found.");
  let title = `FinSight AI - ${label(type)}`;
  let sections: Section[];
  if (type === "report") {
    const report = await db.financialReport.findFirst({
      where: { id: params.get("id") || "", workspaceId },
    });
    if (!report) throw new HttpError(404, "Report not found.");
    // Export the saved snapshot; current filters and live records never replace its contents.
    title = report.title;
    sections = reportSections(report);
  } else {
    const currency = params.get("currency")
      ? currencyCode(params.get("currency")!)
      : undefined;
    const start = parseDate(params.get("start"), "Start date");
    const end = parseDate(params.get("end"), "End date");
    if (start && end && start > end)
      throw new HttpError(
        400,
        "The start date must be on or before the end date.",
      );
    const date = {
      ...(start ? { gte: start } : {}),
      ...(end ? { lt: new Date(end.getTime() + 86_400_000) } : {}),
    };
    const filtered = (key: string) => {
      const value = params.get(key);
      return value && value.toLowerCase() !== "all" ? value : undefined;
    };
    const status = filtered("status");
    const category = filtered("category");
    const direction = filtered("direction")?.toLowerCase();
    if (direction && !["incoming", "outgoing"].includes(direction))
      throw new HttpError(400, "Choose incoming or outgoing payments.");
    const q = (params.get("q") || "").toLowerCase();
    const includes = (values: unknown[]) =>
      values.join(" ").toLowerCase().includes(q);
    let rows: Row[];
    if (type === "transactions") {
      const amount: { gte?: number; lte?: number } = {};
      for (const [parameter, operator] of [
        ["minAmount", "gte"],
        ["maxAmount", "lte"],
      ] as const) {
        const value = params.get(parameter);
        if (!value) continue;
        if (!currency)
          throw new HttpError(
            400,
            "Select a currency when filtering by amount.",
          );
        try {
          amount[operator] = toMinor(value, currency);
        } catch {
          throw new HttpError(
            400,
            `${label(parameter)} is not a valid amount for ${currency}.`,
          );
        }
        if (amount[operator]! < 0)
          throw new HttpError(400, "Amount filters cannot be negative.");
      }
      if (
        amount.gte !== undefined &&
        amount.lte !== undefined &&
        amount.gte > amount.lte
      )
        throw new HttpError(
          400,
          "Minimum amount must not exceed maximum amount.",
        );
      const sort = params.get("sort");
      const orderBy: Prisma.TransactionOrderByWithRelationInput =
        sort === "largest"
          ? { amount: "desc" }
          : sort === "smallest"
            ? { amount: "asc" }
            : { date: sort === "oldest" ? "asc" : "desc" };
      const txs = await db.transaction.findMany({
        where: {
          workspaceId,
          currency,
          date,
          status,
          category,
          amount,
          ...(direction
            ? {
                direction: {
                  in: [direction, direction.toUpperCase(), label(direction)],
                },
              }
            : {}),
        },
        orderBy: [orderBy, { id: "asc" }],
        take: MAX_ROWS + 1,
      });
      // Check before JS search: never silently miss results beyond a truncated candidate query.
      // JS matches the table's combined-field case-insensitive search on both supported databases.
      enforceLimit(txs.length);
      rows = txs
        .filter((t) =>
          includes([
            t.sender,
            t.recipient,
            t.description,
            t.reference,
            t.externalId,
          ]),
        )
        .map((t) => ({
          ID: t.externalId,
          Date: t.date.toISOString().slice(0, 10),
          Sender: t.sender,
          Recipient: t.recipient,
          [`Amount (${t.currency})`]: t.amount / 10 ** decimals(t.currency),
          Currency: t.currency,
          Direction: t.direction,
          Description: t.description,
          Reference: t.reference,
          Category: t.category,
          Status: t.status,
          Method: t.paymentMethod,
        }));
    } else if (type === "invoices") {
      const invoices = await db.invoice.findMany({
        where: {
          workspaceId,
          currency,
          status,
          ...(start || end ? { date } : {}),
        },
        orderBy: [{ date: "desc" }, { id: "asc" }],
        take: MAX_ROWS + 1,
      });
      enforceLimit(invoices.length);
      rows = invoices
        .filter((i) => includes([i.number, i.supplier, i.customer]))
        .map((i) => ({
          Number: i.number,
          Supplier: i.supplier,
          Customer: i.customer,
          Date: i.date?.toISOString().slice(0, 10),
          Due: i.dueDate?.toISOString().slice(0, 10),
          [`Subtotal (${i.currency})`]: i.subtotal / 10 ** decimals(i.currency),
          [`Tax (${i.currency})`]: i.tax / 10 ** decimals(i.currency),
          [`Total (${i.currency})`]: i.total / 10 ** decimals(i.currency),
          Currency: i.currency,
          Status: i.status,
        }));
    } else if (type === "findings") {
      const linkedScope: Prisma.AnomalyFindingWhereInput =
        currency || start || end || direction
          ? {
              OR: [
                {
                  transaction: {
                    workspaceId,
                    currency,
                    date,
                    ...(direction
                      ? {
                          direction: {
                            in: [
                              direction,
                              direction.toUpperCase(),
                              label(direction),
                            ],
                          },
                        }
                      : {}),
                  },
                },
                ...(!direction
                  ? [
                      {
                        invoice: {
                          workspaceId,
                          currency,
                          ...(start || end ? { date } : {}),
                        },
                      },
                    ]
                  : []),
                ...(!currency && !direction
                  ? [{ transactionId: null, invoiceId: null, createdAt: date }]
                  : []),
              ],
            }
          : {};
      const findings = await db.anomalyFinding.findMany({
        where: { workspaceId, status, category, ...linkedScope },
        orderBy: { createdAt: "desc" },
        take: MAX_ROWS + 1,
      });
      enforceLimit(findings.length);
      rows = findings
        .filter((f) =>
          includes([f.category, f.priority, f.explanation, f.nextStep]),
        )
        .map((f) => ({
          ID: f.id,
          Category: f.category,
          Priority: f.priority,
          Status: f.status,
          Explanation: f.explanation,
          Evidence: f.evidence,
          "Next step": f.nextStep,
        }));
    } else throw new HttpError(400, "Unknown export type.");
    sections = [{ name: label(type), rows }];
  }
  enforceLimit(
    sections.reduce((count, section) => count + section.rows.length, 0),
  );
  const filename = `finsight-${workspace.isDemo ? "fictional-demo-" : ""}${type}.${format}`;
  let body: Buffer;
  let mimeType: string;
  if (format === "csv") {
    const rows: Row[] =
      type === "report"
        ? sections.flatMap((section) =>
            section.rows.length
              ? section.rows.map((row) => ({ Section: section.name, ...row }))
              : [
                  {
                    Section: section.name,
                    Note: "No records in this section.",
                  },
                ],
          )
        : sections[0].rows;
    const columns = columnsFor(rows);
    if (!columns.length) columns.push("No records found");
    const quote = (value: unknown) =>
      `"${(typeof value === "number" ? String(value) : safeCell(value)).replaceAll('"', '""')}"`;
    body = Buffer.from(
      "\uFEFF" +
        [
          columns.map(quote).join(","),
          ...rows.map((row) =>
            columns.map((column) => quote(row[column])).join(","),
          ),
        ].join("\r\n"),
    );
    mimeType = "text/csv; charset=utf-8";
  } else if (format === "xlsx") {
    const workbook = new ExcelJS.Workbook();
    workbook.creator = "FinSight AI";
    workbook.title = title;
    workbook.subject =
      type === "report"
        ? "Saved financial report snapshot"
        : "Filtered financial records";
    for (const section of sections) {
      const sheet = workbook.addWorksheet(section.name.slice(0, 31));
      const columns = columnsFor(section.rows);
      if (!columns.length) columns.push("No records in this section");
      sheet.columns = columns.map((column) => ({
        header: column,
        key: column,
        width: ["Value", "Explanation", "Description", "Next step"].includes(
          column,
        )
          ? 58
          : 25,
      }));
      for (const row of section.rows) {
        const added = sheet.addRow(
          Object.fromEntries(
            columns.map((column) => [
              column,
              typeof row[column] === "number"
                ? row[column]
                : safeCell(row[column]),
            ]),
          ),
        );
        added.alignment = { vertical: "top", wrapText: true };
        columns.forEach((column, index) => {
          const currency =
            /\(([A-Z]{3})\)$/.exec(column)?.[1] ||
            (column === "Value" &&
            typeof row.Currency === "string" &&
            row.Currency
              ? row.Currency
              : undefined);
          if (currency && typeof row[column] === "number") {
            const pattern = `#,##0${decimals(currency) ? `.${"0".repeat(decimals(currency))}` : ""}`;
            added.getCell(index + 1).numFmt = `${pattern};[Red]-${pattern}`;
          }
        });
      }
      sheet.getRow(1).font = { bold: true, color: { argb: "FFFFFFFF" } };
      sheet.getRow(1).fill = {
        type: "pattern",
        pattern: "solid",
        fgColor: { argb: "FF151E29" },
      };
      sheet.getRow(1).height = 28;
      sheet.views = [{ state: "frozen", ySplit: 1 }];
      sheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: Math.max(1, sheet.rowCount), column: columns.length },
      };
    }
    body = Buffer.from(await workbook.xlsx.writeBuffer());
    mimeType =
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
  } else {
    const pdf = new jsPDF({ orientation: "landscape" });
    const width = pdf.internal.pageSize.getWidth();
    const height = pdf.internal.pageSize.getHeight();
    let y = 18;
    pdf.setTextColor(21, 30, 41);
    pdf.setFont("helvetica", "bold");
    pdf.setFontSize(18);
    const heading = pdf.splitTextToSize(title, width - 28);
    pdf.text(heading, 14, y);
    y += heading.length * 8;
    pdf.setFont("helvetica", "normal");
    pdf.setFontSize(9);
    pdf.text(
      `${workspace.name}${workspace.isDemo ? " | FICTIONAL DEMO DATA" : ""}`,
      14,
      y,
    );
    y += 6;
    pdf.setTextColor(90, 100, 110);
    pdf.text(
      type === "report"
        ? "Saved report snapshot | All monetary values are in the labeled currency's major units."
        : "Filtered financial records | All monetary values are in the labeled currency's major units.",
      14,
      y,
    );
    y += 10;
    for (const section of sections.filter((section) => section.rows.length)) {
      if (y > height - 38) {
        pdf.addPage();
        y = 20;
      }
      pdf.setTextColor(21, 30, 41);
      pdf.setFont("helvetica", "bold");
      pdf.setFontSize(12);
      pdf.text(section.name, 14, y);
      y += 5;
      const columns = columnsFor(section.rows);
      if (!columns.length) {
        pdf.setFont("helvetica", "normal");
        pdf.setFontSize(9);
        pdf.text("No records in this section.", 14, y + 3);
        y += 14;
        continue;
      }
      autoTable(pdf, {
        startY: y,
        head: [columns],
        body: section.rows.map((row) =>
          columns.map((column) => {
            const value = row[column];
            const currency =
              /\(([A-Z]{3})\)$/.exec(column)?.[1] ||
              (column === "Value" &&
              typeof row.Currency === "string" &&
              row.Currency
                ? row.Currency
                : undefined);
            return typeof value === "number" && currency
              ? value.toLocaleString("en-GB", {
                  minimumFractionDigits: decimals(currency),
                  maximumFractionDigits: decimals(currency),
                })
              : textCell(value);
          }),
        ),
        styles: {
          fontSize: columns.length > 8 ? 7 : 8,
          cellPadding: columns.length > 8 ? 1.5 : 2.5,
          overflow: "linebreak",
        },
        headStyles: { fillColor: [21, 30, 41], fontStyle: "bold" },
        alternateRowStyles: { fillColor: [246, 248, 250] },
        horizontalPageBreak: columns.length > 14,
        horizontalPageBreakRepeat: [
          0,
          ...["Number", "Invoice number"]
            .map((name) => columns.indexOf(name))
            .filter((index) => index > 0),
        ],
        margin: { top: 18, right: 14, bottom: 18, left: 14 },
      });
      y =
        (pdf as jsPDF & { lastAutoTable: { finalY: number } }).lastAutoTable
          .finalY + 12;
    }
    const emptySections = sections
      .filter((section) => !section.rows.length)
      .map((section) => section.name);
    if (emptySections.length) {
      pdf.setFont("helvetica", "normal");
      pdf.setFontSize(9);
      pdf.setTextColor(90, 100, 110);
      const emptyNote = pdf.splitTextToSize(
        `No records in: ${emptySections.join(", ")}.`,
        width - 28,
      );
      if (y + emptyNote.length * 5 > height - 18) {
        pdf.addPage();
        y = 20;
      }
      pdf.text(emptyNote, 14, y);
    }
    const pages = pdf.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      pdf.setPage(page);
      pdf.setFontSize(8);
      pdf.setTextColor(110, 120, 130);
      pdf.text("FinSight AI | Private financial information", 14, height - 8);
      pdf.text(`${page} / ${pages}`, width - 14, height - 8, {
        align: "right",
      });
    }
    body = Buffer.from(pdf.output("arraybuffer"));
    mimeType = "application/pdf";
  }
  return new Response(new Uint8Array(body), {
    headers: {
      "Content-Type": mimeType,
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
