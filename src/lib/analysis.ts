import { createHash } from "node:crypto";
import {
  Prisma,
  type Invoice,
  type ReconciliationMatch,
  type Transaction,
} from "@prisma/client";
import { db } from "@/lib/db";
import { ValidationError } from "@/lib/errors";
import { decimals, money, toMinor } from "@/lib/utils";

const DAY = 86_400_000;
const CLOSED_FINDINGS = ["Confirmed", "Dismissed"];
const EXCLUDED_TRANSACTIONS = [
  "failed",
  "cancelled",
  "canceled",
  "reversed",
  "pending",
];
const EXCLUDED_INVOICES = ["rejected", "cancelled", "canceled"];
const REPORT_TYPES = [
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
type Client = Prisma.TransactionClient;
type Allocation = Pick<ReconciliationMatch, "amount" | "invoiceAmount" | "fee">;
type TransactionWithMatches = Transaction & { matches: Allocation[] };
type InvoiceWithMatches = Invoice & { matches: Allocation[] };
type ApprovalOptions = {
  amount?: number;
  invoiceAmount?: number;
  fee?: number;
  exchangeRate?: number;
};
type FindingInput = Omit<
  Prisma.AnomalyFindingUncheckedCreateInput,
  "workspaceId"
>;

const normalize = (value: string) =>
  value
    .toLocaleLowerCase("en")
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
const compact = (value: string) => normalize(value).replace(/ /g, "");
const activeTransaction = (value: Pick<Transaction, "status" | "amount">) =>
  value.amount > 0 &&
  !EXCLUDED_TRANSACTIONS.includes(value.status.toLowerCase());
const activeInvoice = (value: Pick<Invoice, "status">) =>
  !EXCLUDED_INVOICES.includes(value.status.toLowerCase());
const incoming = (value: Pick<Transaction, "direction">) =>
  value.direction.toLowerCase() === "incoming";
const day = (date: Date) => date.toISOString().slice(0, 10);
const counterparty = (transaction: Transaction) =>
  incoming(transaction) ? transaction.sender : transaction.recipient;
const sum = <T>(values: T[], read: (value: T) => number) =>
  values.reduce((total, value) => total + read(value), 0);
const bankConsumption = (
  allocation: Allocation,
  transaction: Pick<Transaction, "direction">,
) =>
  allocation.amount +
  (incoming(transaction) ? -allocation.fee : allocation.fee);
const remainingTransaction = (transaction: TransactionWithMatches) =>
  Math.max(
    0,
    transaction.amount -
      sum(transaction.matches, (allocation) =>
        bankConsumption(allocation, transaction),
      ),
  );
const remainingInvoice = (invoice: InvoiceWithMatches) =>
  invoice.status === "Paid"
    ? 0
    : Math.max(
        0,
        invoice.total - sum(invoice.matches, (match) => match.invoiceAmount),
      );
const json = (value: unknown) =>
  JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
const fingerprint = (rule: string, ids: string[]) =>
  `${rule}:${createHash("sha256").update(JSON.stringify(ids)).digest("hex")}`;

function currencyCode(value: string) {
  const code = value.trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(code))
    throw new ValidationError("Choose a three-letter currency code.");
  decimals(code);
  return code;
}

async function workspace(client: Client, workspaceId: string) {
  const result = await client.workspace.findFirst({
    where: { id: workspaceId },
  });
  if (!result) throw new ValidationError("Workspace not found.");
  return result;
}

function approvedWhere(workspaceId: string) {
  return {
    workspaceId,
    status: "Approved",
    transaction: { workspaceId },
    invoice: { workspaceId },
  };
}

async function atomic<T>(
  operation: (client: Client) => Promise<T>,
): Promise<T> {
  // Serializable prevents two approvals from both spending the same remaining balance.
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(operation, {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 10_000,
        timeout: 30_000,
      });
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (attempt >= 2 || !["P2034", "P1008"].includes(code ?? "")) throw error;
    }
  }
}

function totals(
  transactions: TransactionWithMatches[],
  invoices: InvoiceWithMatches[],
) {
  const incomingTotal = sum(
    transactions.filter(incoming),
    (transaction) => transaction.amount,
  );
  const outgoingTotal = sum(
    transactions.filter((transaction) => !incoming(transaction)),
    (transaction) => transaction.amount,
  );
  return {
    incoming: incomingTotal,
    outgoing: outgoingTotal,
    netCashFlow: incomingTotal - outgoingTotal,
    invoiceValue: sum(invoices, (invoice) => invoice.total),
    outstandingValue: sum(invoices, remainingInvoice),
    paidInvoices: invoices.filter((invoice) => remainingInvoice(invoice) === 0)
      .length,
    outstandingInvoices: invoices.filter(
      (invoice) => remainingInvoice(invoice) > 0,
    ).length,
    unmatchedTransactions: transactions.filter(
      (transaction) => remainingTransaction(transaction) > 0,
    ).length,
    transactionCount: transactions.length,
  };
}

export async function getOverview(workspaceId: string, currency?: string) {
  return db.$transaction(async (client) => {
    const owner = await workspace(client, workspaceId);
    const selectedCurrency = currencyCode(currency || owner.currency);
    const [
      transactionRecords,
      invoiceRecords,
      documentCount,
      findings,
      transactionCurrencies,
      invoiceCurrencies,
    ] = await Promise.all([
      client.transaction.findMany({
        where: { workspaceId, currency: selectedCurrency },
        include: { matches: { where: approvedWhere(workspaceId) } },
        orderBy: { date: "asc" },
      }),
      client.invoice.findMany({
        where: { workspaceId, currency: selectedCurrency },
        include: { matches: { where: approvedWhere(workspaceId) } },
      }),
      client.document.count({ where: { workspaceId } }),
      client.anomalyFinding.findMany({
        where: {
          workspaceId,
          status: { notIn: CLOSED_FINDINGS },
          transaction: { workspaceId, currency: selectedCurrency },
        },
        select: { transactionId: true },
      }),
      client.transaction.findMany({
        where: { workspaceId },
        distinct: ["currency"],
        select: { currency: true },
      }),
      client.invoice.findMany({
        where: { workspaceId },
        distinct: ["currency"],
        select: { currency: true },
      }),
    ]);
    const transactions = transactionRecords.filter(activeTransaction);
    const invoices = invoiceRecords.filter(activeInvoice);
    const summary = totals(transactions, invoices);
    const chart = new Map<
      string,
      { date: string; incoming: number; outgoing: number }
    >();
    const categories = new Map<string, number>();
    for (const transaction of transactions) {
      const date = day(transaction.date);
      const point = chart.get(date) ?? { date, incoming: 0, outgoing: 0 };
      point[incoming(transaction) ? "incoming" : "outgoing"] +=
        transaction.amount;
      chart.set(date, point);
      if (!incoming(transaction))
        categories.set(
          transaction.category,
          (categories.get(transaction.category) ?? 0) + transaction.amount,
        );
    }
    const validIds = new Set(transactions.map((transaction) => transaction.id));
    const flaggedTransactions = new Set(
      findings.flatMap((finding) =>
        finding.transactionId && validIds.has(finding.transactionId)
          ? [finding.transactionId]
          : [],
      ),
    ).size;
    const insights: Array<{
      title: string;
      description: string;
      priority: string;
    }> = [];
    if (flaggedTransactions)
      insights.push({
        title: "Transactions need a closer look",
        description: `${flaggedTransactions} ${selectedCurrency} transactions have open findings. These are review signals, not fraud determinations.`,
        priority: "High",
      });
    if (summary.outstandingInvoices)
      insights.push({
        title: "Outstanding invoice balance",
        description: `${summary.outstandingInvoices} invoices have ${money(summary.outstandingValue, selectedCurrency)} remaining. Pending-review invoices are included.`,
        priority: "Medium",
      });
    if (summary.unmatchedTransactions)
      insights.push({
        title: "Reconciliation to complete",
        description: `${summary.unmatchedTransactions} transactions have an unallocated balance. Suggestions require your approval.`,
        priority: "Medium",
      });
    if (transactions.length)
      insights.push({
        title: "Recorded net cash flow",
        description: `${money(summary.netCashFlow, selectedCurrency)} across ${transactions.length} completed transactions. Other currencies are excluded.`,
        priority: summary.netCashFlow < 0 ? "Medium" : "Low",
      });
    if (!transactions.length && !invoices.length)
      insights.push({
        title: "Start with your financial records",
        description: `Import a statement or invoice to calculate your ${selectedCurrency} overview.`,
        priority: "Low",
      });
    return {
      currency: selectedCurrency,
      ...summary,
      flaggedTransactions,
      documentCount,
      chart: [...chart.values()],
      categories: [...categories]
        .map(([name, value]) => ({ name, value }))
        .sort((a, b) => b.value - a.value),
      insights,
      currencies: [
        ...new Set([
          owner.currency,
          ...transactionCurrencies.map((record) => record.currency),
          ...invoiceCurrencies.map((record) => record.currency),
        ]),
      ].sort(),
    };
  });
}

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length % 2
    ? sorted[Math.floor(sorted.length / 2)]
    : (sorted[sorted.length / 2 - 1] + sorted[sorted.length / 2]) / 2;
}

function numericSetting(
  settings: Record<string, unknown>,
  key: string,
  fallback: number,
  min: number,
  max: number,
) {
  const value = settings[key];
  return typeof value === "number" &&
    Number.isFinite(value) &&
    value >= min &&
    value <= max
    ? value
    : fallback;
}

export async function detectAnomalies(workspaceId: string) {
  return atomic(async (client) => {
    const owner = await workspace(client, workspaceId);
    const settings =
      owner.settings &&
      typeof owner.settings === "object" &&
      !Array.isArray(owner.settings)
        ? (owner.settings as Record<string, unknown>)
        : {};
    const duplicateDays = numericSetting(settings, "duplicateDays", 3, 0, 365);
    const frequencyThreshold = Math.ceil(
      numericSetting(settings, "frequencyThreshold", 4, 2, 1000),
    );
    const relativeMultiplier = numericSetting(
      settings,
      "relativeMultiplier",
      5,
      1.1,
      1000,
    );
    const statisticalZ = numericSetting(settings, "statisticalZ", 3.5, 2, 20);
    const [records, invoiceRecords] = await Promise.all([
      client.transaction.findMany({
        where: { workspaceId },
        orderBy: [{ date: "asc" }, { id: "asc" }],
        include: {
          matches: {
            where: {
              workspaceId,
              status: { in: ["Approved", "Potential Match"] },
              invoice: { workspaceId },
            },
          },
          document: {
            where: { workspaceId },
            select: { workspaceId: true, kind: true },
          },
        },
      }),
      client.invoice.findMany({
        where: { workspaceId },
        orderBy: { id: "asc" },
        include: { items: true },
      }),
    ]);
    const transactions = records.filter(activeTransaction);
    const invoices = invoiceRecords.filter(activeInvoice);
    const findings: FindingInput[] = [];
    const duplicates = new Map<string, typeof transactions>();
    const frequency = new Map<string, typeof transactions>();
    const populations = new Map<string, typeof transactions>();
    for (const transaction of transactions) {
      const duplicateKey = JSON.stringify([
        transaction.currency,
        transaction.direction.toLowerCase(),
        normalize(transaction.sender),
        normalize(transaction.recipient),
        transaction.amount,
      ]);
      const previous = duplicates.get(duplicateKey) ?? [];
      const other = previous.at(-1);
      if (
        other &&
        transaction.date.getTime() - other.date.getTime() <= duplicateDays * DAY
      )
        findings.push({
          transactionId: transaction.id,
          fingerprint: fingerprint(
            "duplicate-payment",
            [other.id, transaction.id].sort(),
          ),
          category: "Duplicate payment",
          priority: "High",
          explanation: `Two ${money(transaction.amount, transaction.currency)} payments have the same sender, recipient and direction within ${duplicateDays} days.`,
          evidence: {
            transactionIds: [other.id, transaction.id],
            amount: transaction.amount,
            currency: transaction.currency,
            dates: [other.date.toISOString(), transaction.date.toISOString()],
            duplicateDays,
          },
          nextStep:
            "Compare the bank references and supporting invoices; repeated amounts may be legitimate.",
        });
      previous.push(transaction);
      duplicates.set(duplicateKey, previous);
      const frequencyKey = JSON.stringify([
        day(transaction.date),
        transaction.currency,
        transaction.direction.toLowerCase(),
        normalize(counterparty(transaction)),
      ]);
      frequency.set(frequencyKey, [
        ...(frequency.get(frequencyKey) ?? []),
        transaction,
      ]);
      const populationKey = `${transaction.currency}:${transaction.direction.toLowerCase()}`;
      populations.set(populationKey, [
        ...(populations.get(populationKey) ?? []),
        transaction,
      ]);
      const configuredCurrencies = settings.largeAmountByCurrency as
        Record<string, unknown> | undefined;
      const defaultLarge = toMinor(5000, transaction.currency);
      const largeAmount = numericSetting(
        configuredCurrencies && typeof configuredCurrencies === "object"
          ? configuredCurrencies
          : settings,
        configuredCurrencies ? transaction.currency : "largeAmount",
        defaultLarge,
        1,
        2_000_000_000,
      );
      if (transaction.amount >= largeAmount)
        findings.push({
          transactionId: transaction.id,
          fingerprint: fingerprint("large-payment", [transaction.id]),
          category: "Large payment",
          priority: transaction.amount >= largeAmount * 2 ? "High" : "Medium",
          explanation: `${money(transaction.amount, transaction.currency)} meets the configured ${money(largeAmount, transaction.currency)} review threshold.`,
          evidence: {
            amount: transaction.amount,
            threshold: largeAmount,
            currency: transaction.currency,
          },
          nextStep:
            "Confirm the amount, authorization and business purpose against supporting records.",
        });
      if (
        !incoming(transaction) &&
        !transaction.matches.length &&
        !(
          transaction.document?.workspaceId === workspaceId &&
          transaction.document.kind === "invoice"
        )
      )
        findings.push({
          transactionId: transaction.id,
          fingerprint: fingerprint("missing-invoice", [transaction.id]),
          category: "Missing supporting invoice",
          priority: "Medium",
          explanation: `No invoice is linked or proposed for this ${money(transaction.amount, transaction.currency)} outgoing payment.`,
          evidence: {
            transactionId: transaction.id,
            amount: transaction.amount,
            currency: transaction.currency,
            linkedInvoiceCount: 0,
          },
          nextStep:
            "Upload an invoice or receipt, run matching, or dismiss with a documented reason if an invoice is not expected.",
        });
      const weekend = [0, 6].includes(transaction.date.getUTCDay());
      const hour = transaction.date.getUTCHours();
      // Midnight is usually a date-only import, so it is not evidence of overnight activity.
      const hasTime =
        hour !== 0 ||
        transaction.date.getUTCMinutes() !== 0 ||
        transaction.date.getUTCSeconds() !== 0;
      const overnight = hasTime && (hour < 6 || hour >= 22);
      if (settings.unusualTiming !== false && (weekend || overnight))
        findings.push({
          transactionId: transaction.id,
          fingerprint: fingerprint("unusual-timing", [transaction.id]),
          category: "Unusual timing",
          priority: "Low",
          explanation: `The recorded payment date is ${weekend ? "on a weekend" : "outside 06:00–22:00 UTC"}${weekend && overnight ? " and outside 06:00–22:00 UTC" : ""}. Bank posting dates may differ from initiation dates.`,
          evidence: {
            date: transaction.date.toISOString(),
            timezone: "UTC",
            weekend,
            overnight,
            timePresent: hasTime,
          },
          nextStep:
            "Check the bank posting schedule and whether this timing is expected for the business.",
        });
    }
    for (const group of frequency.values()) {
      if (group.length < frequencyThreshold) continue;
      const first = group[0];
      findings.push({
        transactionId: first.id,
        fingerprint: fingerprint("frequency", [
          day(first.date),
          first.currency,
          first.direction,
          normalize(counterparty(first)),
        ]),
        category: "Frequent payments",
        priority: "Medium",
        explanation: `${group.length} ${first.currency} payments to/from ${counterparty(first)} were recorded on ${day(first.date)}, meeting the ${frequencyThreshold}-payment daily threshold.`,
        evidence: {
          transactionIds: group.map((record) => record.id),
          count: group.length,
          threshold: frequencyThreshold,
          currency: first.currency,
          date: day(first.date),
          timezone: "UTC",
        },
        nextStep:
          "Confirm whether these payments represent a normal batch, separate orders or unintended repetition.",
      });
    }
    for (const group of populations.values()) {
      if (group.length < 6) continue;
      const baseline = median(group.map((record) => record.amount));
      const deviation = median(
        group.map((record) => Math.abs(record.amount - baseline)),
      );
      for (const transaction of group) {
        const ratio = baseline > 0 ? transaction.amount / baseline : 0;
        const robustZ =
          deviation > 0
            ? (0.6745 * (transaction.amount - baseline)) / deviation
            : null;
        if (
          ratio < relativeMultiplier &&
          !(robustZ !== null && robustZ >= statisticalZ)
        )
          continue;
        findings.push({
          transactionId: transaction.id,
          fingerprint: fingerprint("relative-outlier", [transaction.id]),
          category: "Unusual amount",
          priority: "High",
          explanation: `${money(transaction.amount, transaction.currency)} is ${ratio.toFixed(1)}× the median of ${group.length} recorded ${transaction.direction.toLowerCase()} ${transaction.currency} payments${robustZ !== null ? ` (robust z-score ${robustZ.toFixed(1)})` : ""}.`,
          evidence: {
            amount: transaction.amount,
            currency: transaction.currency,
            sampleSize: group.length,
            median: baseline,
            medianAbsoluteDeviation: deviation,
            ratio,
            relativeMultiplier,
            robustZ,
            statisticalZ,
          },
          nextStep:
            "Compare this payment with its invoice and business context. A statistical outlier is not proof of an error.",
        });
      }
    }
    const invoiceGroups = new Map<string, typeof invoices>();
    for (const invoice of invoices) {
      const key = JSON.stringify([
        normalize(invoice.supplier),
        compact(invoice.number),
        invoice.currency,
      ]);
      if (compact(invoice.number))
        invoiceGroups.set(key, [...(invoiceGroups.get(key) ?? []), invoice]);
      const issues: string[] = [];
      if (Math.abs(invoice.subtotal + invoice.tax - invoice.total) > 1)
        issues.push("Subtotal plus tax does not equal the invoice total.");
      const lineTotal = sum(invoice.items, (item) => item.total);
      if (invoice.items.length && Math.abs(lineTotal - invoice.subtotal) > 1)
        issues.push("The sum of net line totals does not equal the subtotal.");
      const incorrectLines = invoice.items.filter(
        (item) =>
          Math.abs(Math.round(item.quantity * item.unitPrice) - item.total) > 1,
      );
      if (incorrectLines.length)
        issues.push(
          `${incorrectLines.length} net line totals differ from quantity × unit price.`,
        );
      if (
        invoice.items.some((item) => item.taxRate > 0) &&
        Math.abs(
          sum(invoice.items, (item) =>
            Math.round((item.total * item.taxRate) / 100),
          ) - invoice.tax,
        ) > Math.max(1, invoice.items.length)
      )
        issues.push("Line tax rates do not reconcile to the invoice tax.");
      if (invoice.total < 0 || invoice.subtotal < 0 || invoice.tax < 0)
        issues.push("Negative values require a credit-note review.");
      if (issues.length)
        findings.push({
          invoiceId: invoice.id,
          fingerprint: fingerprint("invoice-math", [invoice.id]),
          category: "Invoice amount mismatch",
          priority: "High",
          explanation: issues.join(" "),
          evidence: {
            invoiceId: invoice.id,
            currency: invoice.currency,
            subtotal: invoice.subtotal,
            tax: invoice.tax,
            total: invoice.total,
            netLineTotal: lineTotal,
            incorrectLineIds: incorrectLines.map((item) => item.id),
            issues,
            roundingTolerance: 1,
          },
          nextStep:
            "Check the original invoice, discounts and extraction accuracy; edit the reviewed values before reconciliation.",
        });
    }
    for (const group of invoiceGroups.values()) {
      for (const invoice of group.slice(1))
        findings.push({
          invoiceId: invoice.id,
          fingerprint: fingerprint(
            "duplicate-invoice",
            [group[0].id, invoice.id].sort(),
          ),
          category: "Duplicate invoice",
          priority: "High",
          explanation: `Invoice number ${invoice.number} appears more than once for ${invoice.supplier} in ${invoice.currency}.`,
          evidence: {
            invoiceIds: [group[0].id, invoice.id],
            number: invoice.number,
            supplier: invoice.supplier,
            currency: invoice.currency,
            totals: [group[0].total, invoice.total],
          },
          nextStep:
            "Compare the originals and supplier details before paying either record.",
        });
    }
    for (const finding of findings) {
      const data = { ...finding, workspaceId };
      await client.anomalyFinding.upsert({
        where: {
          workspaceId_fingerprint: {
            workspaceId,
            fingerprint: finding.fingerprint,
          },
        },
        create: data,
        update: {
          category: finding.category,
          priority: finding.priority,
          explanation: finding.explanation,
          evidence: finding.evidence,
          nextStep: finding.nextStep,
        },
      });
    }
    return client.anomalyFinding.findMany({
      where: { workspaceId },
      orderBy: { createdAt: "desc" },
    });
  });
}

function nameSimilarity(first: string, second: string) {
  const left = normalize(first);
  const right = normalize(second);
  if (!left || !right) return 0;
  if (left === right) return 1;
  const commonLegalWords = new Set([
    "ltd",
    "limited",
    "llc",
    "inc",
    "gmbh",
    "uab",
    "company",
    "co",
    "the",
  ]);
  const a = new Set(
    left
      .split(" ")
      .filter((word) => word.length > 1 && !commonLegalWords.has(word)),
  );
  const b = new Set(
    right
      .split(" ")
      .filter((word) => word.length > 1 && !commonLegalWords.has(word)),
  );
  if (!a.size || !b.size) return 0;
  return (
    [...a].filter((word) => b.has(word)).length / new Set([...a, ...b]).size
  );
}

export async function suggestMatches(workspaceId: string) {
  return atomic(async (client) => {
    await workspace(client, workspaceId);
    const [transactionRecords, invoiceRecords, existingMatches] =
      await Promise.all([
        client.transaction.findMany({
          where: { workspaceId },
          include: { matches: { where: approvedWhere(workspaceId) } },
        }),
        client.invoice.findMany({
          where: { workspaceId },
          include: { matches: { where: approvedWhere(workspaceId) } },
        }),
        client.reconciliationMatch.findMany({
          where: { workspaceId },
          select: { transactionId: true, invoiceId: true, status: true },
        }),
      ]);
    const existing = new Map(
      existingMatches.map((match) => [
        `${match.transactionId}:${match.invoiceId}`,
        match.status,
      ]),
    );
    for (const transaction of transactionRecords.filter(activeTransaction)) {
      const available = remainingTransaction(transaction);
      if (!available) continue;
      for (const invoice of invoiceRecords.filter(activeInvoice)) {
        const outstanding = remainingInvoice(invoice);
        const previous = existing.get(`${transaction.id}:${invoice.id}`);
        if (!outstanding || (previous && previous !== "Potential Match"))
          continue;
        const sameCurrency = transaction.currency === invoice.currency;
        const party = incoming(transaction)
          ? invoice.customer
          : invoice.supplier;
        const partyScore = nameSimilarity(counterparty(transaction), party);
        const reference = compact(
          `${transaction.reference} ${transaction.description}`,
        );
        const number = compact(invoice.number);
        // Short invoice numbers must match a whole token to avoid accidental substring evidence.
        const referenceMatch =
          number.length >= 4
            ? reference.includes(number)
            : number.length >= 2 &&
              normalize(`${transaction.reference} ${transaction.description}`)
                .split(" ")
                .includes(normalize(invoice.number));
        const dateDistance = invoice.date
          ? Math.abs(transaction.date.getTime() - invoice.date.getTime()) / DAY
          : null;
        const exactAmount = sameCurrency && available === outstanding;
        const closeAmount =
          sameCurrency &&
          Math.abs(available - outstanding) <= Math.max(1, outstanding * 0.02);
        if (!referenceMatch && partyScore < 0.5) continue;
        if (!sameCurrency && !referenceMatch) continue;
        if (dateDistance !== null && dateDistance > 180 && !referenceMatch)
          continue;
        const criteria = [
          {
            criterion: "Invoice reference",
            matched: referenceMatch,
            detail: referenceMatch
              ? `Payment text contains ${invoice.number}.`
              : "No invoice-number reference found.",
          },
          {
            criterion: "Counterparty",
            matched: partyScore >= 0.5,
            detail: `${counterparty(transaction)} compared with ${party || "unrecorded invoice counterparty"}.`,
            score: partyScore,
          },
          {
            criterion: "Amount",
            matched: exactAmount,
            detail: sameCurrency
              ? `${money(available, transaction.currency)} bank balance versus ${money(outstanding, invoice.currency)} invoice balance${!exactAmount ? "; a partial allocation may be needed" : ""}.`
              : "Different currencies; explicit exchange rate and allocation review required.",
          },
          {
            criterion: "Date proximity",
            matched: dateDistance !== null && dateDistance <= 45,
            detail:
              dateDistance === null
                ? "Invoice date is missing."
                : `${Math.round(dateDistance)} days between payment and invoice.`,
          },
          {
            criterion: "Currency",
            matched: sameCurrency,
            detail: `${transaction.currency} payment / ${invoice.currency} invoice.`,
          },
        ];
        const confidence = Math.min(
          0.99,
          Math.max(
            0.05,
            0.05 +
              (referenceMatch ? 0.36 : 0) +
              partyScore * 0.25 +
              (exactAmount ? 0.23 : closeAmount ? 0.12 : 0) +
              (dateDistance !== null && dateDistance <= 45 ? 0.07 : 0) +
              (sameCurrency ? 0.03 : 0),
          ),
        );
        if (confidence < 0.3) continue;
        const amount = sameCurrency
          ? Math.min(available, outstanding)
          : available;
        const invoiceAmount = sameCurrency ? amount : outstanding;
        const explanation = `${referenceMatch ? "Invoice reference agrees. " : ""}${partyScore >= 0.5 ? "Counterparty is similar. " : ""}${exactAmount ? "Remaining amounts agree. " : "Review the proposed partial or currency allocation. "}${sameCurrency ? "" : "An exchange rate is required. "}This is a suggestion, not an approved reconciliation.`;
        await client.reconciliationMatch.upsert({
          where: {
            transactionId_invoiceId: {
              transactionId: transaction.id,
              invoiceId: invoice.id,
            },
            workspaceId,
            status: "Potential Match",
          },
          create: {
            workspaceId,
            transactionId: transaction.id,
            invoiceId: invoice.id,
            amount,
            invoiceAmount,
            confidence,
            criteria: json(criteria),
            explanation,
          },
          update: {
            amount,
            invoiceAmount,
            confidence,
            criteria: json(criteria),
            explanation,
          },
        });
      }
    }
    return client.reconciliationMatch.findMany({
      where: {
        workspaceId,
        transaction: { workspaceId },
        invoice: { workspaceId },
      },
      orderBy: { confidence: "desc" },
    });
  });
}

function positiveMinor(value: number, label: string, zero = false) {
  if (
    !Number.isSafeInteger(value) ||
    value < (zero ? 0 : 1) ||
    value > 2_000_000_000
  )
    throw new ValidationError(
      `${label} must be ${zero ? "a non-negative" : "a positive"} integer in minor currency units.`,
    );
  return value;
}

async function refreshInvoiceStatus(
  client: Client,
  workspaceId: string,
  invoiceId: string,
) {
  const invoice = await client.invoice.findFirst({
    where: { id: invoiceId, workspaceId },
    include: { matches: { where: approvedWhere(workspaceId) } },
  });
  if (!invoice) throw new ValidationError("Invoice not found.");
  const allocated = sum(invoice.matches, (match) => match.invoiceAmount);
  const status =
    allocated >= invoice.total
      ? "Paid"
      : allocated > 0
        ? "Partially Paid"
        : "Approved";
  return client.invoice.update({
    where: { id: invoice.id, workspaceId },
    data: { status },
  });
}

async function approveInside(
  client: Client,
  workspaceId: string,
  userId: string,
  id: string,
  options: ApprovalOptions = {},
) {
  const match = await client.reconciliationMatch.findFirst({
    where: { id, workspaceId },
  });
  if (!match) throw new ValidationError("Match not found.");
  if (match.status === "Approved") {
    if (
      Object.entries(options).some(
        ([key, value]) =>
          value !== undefined && value !== match[key as keyof ApprovalOptions],
      )
    )
      throw new ValidationError(
        "Reverse this approved match before changing its allocation.",
      );
    return match;
  }
  if (match.status === "Dismissed")
    throw new ValidationError(
      "This suggestion was dismissed. Create an explicit manual match to reconsider it.",
    );
  const [transaction, invoice] = await Promise.all([
    client.transaction.findFirst({
      where: { id: match.transactionId, workspaceId },
      include: {
        matches: { where: { ...approvedWhere(workspaceId), id: { not: id } } },
      },
    }),
    client.invoice.findFirst({
      where: { id: match.invoiceId, workspaceId },
      include: {
        matches: { where: { ...approvedWhere(workspaceId), id: { not: id } } },
      },
    }),
  ]);
  if (!transaction || !invoice)
    throw new ValidationError(
      "The payment and invoice must belong to this workspace.",
    );
  if (
    !activeTransaction(transaction) ||
    !activeInvoice(invoice) ||
    invoice.total <= 0
  )
    throw new ValidationError(
      "Only completed positive payments and active positive invoices can be reconciled.",
    );
  const sameCurrency = transaction.currency === invoice.currency;
  const amount = positiveMinor(
    options.amount ?? match.amount,
    "Payment principal",
  );
  const invoiceAmount = positiveMinor(
    options.invoiceAmount ?? (sameCurrency ? amount : match.invoiceAmount),
    "Invoice allocation",
  );
  const fee = positiveMinor(options.fee ?? match.fee, "Fee", true);
  const exchangeRate = options.exchangeRate ?? match.exchangeRate;
  if (sameCurrency) {
    if (amount !== invoiceAmount)
      throw new ValidationError(
        "Same-currency payment principal must equal the invoice allocation; record fees separately.",
      );
    if (
      exchangeRate !== null &&
      exchangeRate !== undefined &&
      exchangeRate !== 1
    )
      throw new ValidationError(
        "A same-currency allocation cannot use a different exchange rate.",
      );
  } else {
    if (
      typeof exchangeRate !== "number" ||
      !Number.isFinite(exchangeRate) ||
      exchangeRate <= 0 ||
      exchangeRate > 1e12
    )
      throw new ValidationError(
        "Cross-currency approval requires an explicit positive exchange rate.",
      );
    const converted = Math.round(
      (amount / 10 ** decimals(transaction.currency)) *
        exchangeRate *
        10 ** decimals(invoice.currency),
    );
    if (
      !Number.isSafeInteger(converted) ||
      Math.abs(converted - invoiceAmount) > 1
    )
      throw new ValidationError(
        "The invoice allocation does not agree with the explicit exchange rate (one minor-unit rounding tolerance).",
      );
  }
  const bankAmount = bankConsumption(
    { amount, invoiceAmount, fee },
    transaction,
  );
  if (bankAmount <= 0)
    throw new ValidationError(
      "The allocated bank amount must stay positive after fees.",
    );
  const availableTransaction =
    transaction.amount -
    sum(transaction.matches, (allocation) =>
      bankConsumption(allocation, transaction),
    );
  const availableInvoice =
    invoice.total -
    sum(invoice.matches, (allocation) => allocation.invoiceAmount);
  if (bankAmount > availableTransaction)
    throw new ValidationError(
      "This allocation exceeds the payment’s remaining unallocated balance.",
    );
  if (invoiceAmount > availableInvoice)
    throw new ValidationError(
      "This allocation exceeds the invoice’s remaining outstanding balance.",
    );
  const updated = await client.reconciliationMatch.update({
    where: { id, workspaceId },
    data: {
      amount,
      invoiceAmount,
      fee,
      exchangeRate: sameCurrency ? null : exchangeRate,
      status: "Approved",
      approvedBy: userId,
    },
  });
  const updatedInvoice = await refreshInvoiceStatus(
    client,
    workspaceId,
    invoice.id,
  );
  await client.auditLog.create({
    data: {
      workspaceId,
      userId,
      action: "Reconciliation approved",
      entityType: "ReconciliationMatch",
      entityId: id,
      before: json({ ...match, invoiceStatus: invoice.status }),
      after: json({
        ...updated,
        invoiceStatus: updatedInvoice.status,
        bankAmount,
        transactionCurrency: transaction.currency,
        invoiceCurrency: invoice.currency,
        exchangeRateConvention:
          "Invoice major units per one transaction major unit",
        feeConvention:
          "Outgoing: principal plus fee; incoming: principal minus fee",
      }),
    },
  });
  return updated;
}

export async function approveMatch(
  workspaceId: string,
  userId: string,
  id: string,
  options: ApprovalOptions = {},
) {
  return atomic((client) =>
    approveInside(client, workspaceId, userId, id, options),
  );
}

export async function createManualMatch(
  workspaceId: string,
  userId: string,
  input: {
    transactionId: string;
    invoiceId: string;
    amount: number;
    invoiceAmount: number;
    fee?: number;
    exchangeRate?: number;
  },
) {
  return atomic(async (client) => {
    const [transaction, invoice, existing] = await Promise.all([
      client.transaction.findFirst({
        where: { id: input.transactionId, workspaceId },
        select: { id: true },
      }),
      client.invoice.findFirst({
        where: { id: input.invoiceId, workspaceId },
        select: { id: true },
      }),
      client.reconciliationMatch.findFirst({
        where: {
          workspaceId,
          transactionId: input.transactionId,
          invoiceId: input.invoiceId,
        },
      }),
    ]);
    if (!transaction || !invoice)
      throw new ValidationError(
        "The payment and invoice must belong to this workspace.",
      );
    if (existing?.status === "Approved")
      throw new ValidationError(
        "This pair is already approved. Reverse it before replacing the allocation.",
      );
    const data = {
      amount: positiveMinor(input.amount, "Payment principal"),
      invoiceAmount: positiveMinor(input.invoiceAmount, "Invoice allocation"),
      fee: positiveMinor(input.fee ?? 0, "Fee", true),
      exchangeRate: input.exchangeRate ?? null,
      status: "Potential Match",
      explanation: "Explicit manual allocation requested by the reviewer.",
      criteria: json([
        {
          criterion: "Manual selection",
          matched: true,
          detail: "The reviewer explicitly selected this payment and invoice.",
        },
      ]),
      confidence: 1,
    };
    const match = existing
      ? await client.reconciliationMatch.update({
          where: { id: existing.id, workspaceId },
          data,
        })
      : await client.reconciliationMatch.create({
          data: {
            ...data,
            workspaceId,
            transactionId: transaction.id,
            invoiceId: invoice.id,
          },
        });
    return approveInside(client, workspaceId, userId, match.id, input);
  });
}

export async function reverseMatch(
  workspaceId: string,
  userId: string,
  id: string,
) {
  return atomic(async (client) => {
    const match = await client.reconciliationMatch.findFirst({
      where: { id, workspaceId },
    });
    if (!match) throw new ValidationError("Match not found.");
    if (match.status === "Reversed") return match;
    if (match.status !== "Approved")
      throw new ValidationError("Only an approved allocation can be reversed.");
    const [transaction, invoice] = await Promise.all([
      client.transaction.findFirst({
        where: { id: match.transactionId, workspaceId },
        select: { id: true },
      }),
      client.invoice.findFirst({
        where: { id: match.invoiceId, workspaceId },
        select: { id: true, status: true },
      }),
    ]);
    if (!transaction || !invoice)
      throw new ValidationError(
        "The payment and invoice must belong to this workspace.",
      );
    const updated = await client.reconciliationMatch.update({
      where: { id, workspaceId },
      data: { status: "Reversed", approvedBy: null },
    });
    const updatedInvoice = await refreshInvoiceStatus(
      client,
      workspaceId,
      match.invoiceId,
    );
    await client.auditLog.create({
      data: {
        workspaceId,
        userId,
        action: "Reconciliation reversed",
        entityType: "ReconciliationMatch",
        entityId: id,
        before: json({ ...match, invoiceStatus: invoice.status }),
        after: json({ ...updated, invoiceStatus: updatedInvoice.status }),
      },
    });
    return updated;
  });
}

function reportDate(value: string, label: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value))
    throw new ValidationError(`${label} must be a date in YYYY-MM-DD format.`);
  const result = new Date(`${value}T00:00:00.000Z`);
  if (!Number.isFinite(result.getTime()) || day(result) !== value)
    throw new ValidationError(`${label} is not a valid date.`);
  return result;
}

export async function generateReport(
  workspaceId: string,
  options: { type: string; start: string; end: string; currency: string },
) {
  if (!REPORT_TYPES.includes(options.type))
    throw new ValidationError("Choose a supported report type.");
  const start = reportDate(options.start, "Start date");
  const end = reportDate(options.end, "End date");
  if (start > end)
    throw new ValidationError(
      "The start date must be on or before the end date.",
    );
  const endExclusive = new Date(end.getTime() + DAY);
  const currency = currencyCode(options.currency);
  const range = { gte: start, lt: endExclusive };
  return atomic(async (client) => {
    await workspace(client, workspaceId);
    const [transactionRecords, invoiceRecords, matches, findings] =
      await Promise.all([
        client.transaction.findMany({
          where: { workspaceId, currency, date: range },
          include: { matches: { where: approvedWhere(workspaceId) } },
          orderBy: { date: "asc" },
        }),
        client.invoice.findMany({
          where: {
            workspaceId,
            currency,
            OR: [{ date: range }, { date: null, createdAt: range }],
          },
          include: { matches: { where: approvedWhere(workspaceId) } },
          orderBy: { date: "asc" },
        }),
        client.reconciliationMatch.findMany({
          where: {
            workspaceId,
            transaction: { workspaceId, currency, date: range },
            invoice: { workspaceId },
          },
          include: {
            transaction: { select: { currency: true, direction: true } },
            invoice: { select: { number: true, currency: true } },
          },
        }),
        client.anomalyFinding.findMany({
          where: {
            workspaceId,
            OR: [
              { transaction: { workspaceId, currency, date: range } },
              {
                invoice: {
                  workspaceId,
                  currency,
                  OR: [{ date: range }, { date: null, createdAt: range }],
                },
              },
            ],
          },
          orderBy: { priority: "asc" },
        }),
      ]);
    const transactions = transactionRecords.filter(activeTransaction);
    const invoices = invoiceRecords.filter(activeInvoice);
    const summary = totals(transactions, invoices);
    const transactionRows = transactions.map((transaction) => ({
      id: transaction.id,
      date: day(transaction.date),
      sender: transaction.sender,
      recipient: transaction.recipient,
      direction: transaction.direction,
      amount: transaction.amount,
      currency,
      category: transaction.category,
      reference: transaction.reference,
      description: transaction.description,
      unallocatedAmount: remainingTransaction(transaction),
    }));
    const invoiceRows = invoices.map((invoice) => ({
      id: invoice.id,
      number: invoice.number,
      date: invoice.date ? day(invoice.date) : null,
      dueDate: invoice.dueDate ? day(invoice.dueDate) : null,
      supplier: invoice.supplier,
      customer: invoice.customer,
      subtotal: invoice.subtotal,
      tax: invoice.tax,
      total: invoice.total,
      currency,
      status: invoice.status,
      outstandingAmount: remainingInvoice(invoice),
    }));
    const matchRows = matches.map((match) => ({
      id: match.id,
      transactionId: match.transactionId,
      invoiceId: match.invoiceId,
      invoiceNumber: match.invoice.number,
      amount: match.amount,
      fee: match.fee,
      bankAmount: bankConsumption(match, match.transaction),
      currency: match.transaction.currency,
      invoiceAmount: match.invoiceAmount,
      invoiceCurrency: match.invoice.currency,
      exchangeRate: match.exchangeRate,
      status: match.status,
      confidence: match.confidence,
      explanation: match.explanation,
    }));
    const findingRows = findings.map((finding) => ({
      id: finding.id,
      transactionId: finding.transactionId,
      invoiceId: finding.invoiceId,
      category: finding.category,
      priority: finding.priority,
      status: finding.status,
      explanation: finding.explanation,
      nextStep: finding.nextStep,
    }));
    let rows: unknown[] = transactionRows;
    if (options.type === "Expenses")
      rows = transactionRows.filter(
        (row) => row.direction.toLowerCase() === "outgoing",
      );
    if (options.type === "Revenue")
      rows = transactionRows.filter(
        (row) => row.direction.toLowerCase() === "incoming",
      );
    if (options.type === "Invoices") rows = invoiceRows;
    if (options.type === "Outstanding payments")
      rows = invoiceRows.filter((row) => row.outstandingAmount > 0);
    if (options.type === "Reconciliation") rows = matchRows;
    if (options.type === "Anomalies") rows = findingRows;
    const approved = matches.filter((match) => match.status === "Approved");
    return client.financialReport.create({
      data: {
        workspaceId,
        title: `${options.type} · ${options.start} to ${options.end} · ${currency}`,
        type: options.type,
        startDate: start,
        endDate: end,
        currency,
        data: json({
          version: 1,
          generatedAt: new Date().toISOString(),
          currency,
          amountUnit: "integer minor units",
          start: options.start,
          end: options.end,
          periodBasis:
            "UTC calendar dates, both endpoints inclusive. Invoice creation date is used only when its invoice date is missing.",
          balanceBasis:
            "Invoice and reconciliation balances are current at report generation, not historical balances as of period end.",
          summary: {
            ...summary,
            findingCount: findings.length,
            openFindingCount: findings.filter(
              (finding) => !CLOSED_FINDINGS.includes(finding.status),
            ).length,
            approvedMatches: approved.length,
            allocatedBankAmount: sum(approved, (match) =>
              bankConsumption(match, match.transaction),
            ),
            fees: sum(approved, (match) => match.fee),
          },
          totals: summary,
          rows,
          transactions: transactionRows,
          invoices: invoiceRows,
          matches: matchRows,
          findings: findingRows,
        }),
      },
    });
  });
}
