export type Session = {
  user: { id: string; name: string; email: string; isDemo: boolean };
  workspace: {
    id: string;
    name: string;
    currency: string;
    isDemo: boolean;
    settings: Record<string, unknown>;
  };
  role: string;
  capabilities: { openai: boolean; email: boolean; model: string };
};
export type Transaction = {
  id: string;
  externalId: string;
  date: string;
  sender: string;
  recipient: string;
  amount: number;
  currency: string;
  direction: string;
  description: string;
  reference: string;
  paymentMethod: string;
  category: string;
  status: string;
  documentId?: string;
  matches: Match[];
  findings: Finding[];
  related?: Transaction[];
  audit?: {
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
  }[];
  document?: { id: string; name: string };
};
export type InvoiceItem = {
  id?: string;
  description: string;
  quantity: number;
  unitPrice: number;
  taxRate: number;
  total: number;
};
export type Invoice = {
  id: string;
  number: string;
  documentId?: string;
  date: string | null;
  dueDate: string | null;
  supplier: string;
  supplierAddress: string;
  customer: string;
  customerAddress: string;
  taxId: string;
  currency: string;
  subtotal: number;
  tax: number;
  total: number;
  paymentInfo: string;
  bankAccount: string;
  status: string;
  confidence: number;
  validation: unknown;
  items: InvoiceItem[];
  matches: Match[];
};
export type Match = {
  id: string;
  transactionId: string;
  invoiceId: string;
  amount: number;
  invoiceAmount: number;
  fee: number;
  exchangeRate?: number;
  confidence: number;
  criteria: unknown;
  explanation: string;
  status: string;
  transaction: Transaction;
  invoice: Invoice;
};
export type Finding = {
  id: string;
  category: string;
  priority: string;
  explanation: string;
  evidence: unknown;
  nextStep: string;
  status: string;
  transaction?: Transaction;
  invoice?: Invoice;
  createdAt: string;
};
export type Document = {
  id: string;
  name: string;
  mimeType: string;
  size: number;
  kind: string;
  status: string;
  folder: string;
  error?: string;
  createdAt: string;
  extractedText?: string;
  chunks?: { content: string }[];
  extraction?: unknown;
};
export type Statement = {
  id: string;
  documentId?: string;
  accountName: string;
  accountNumber: string;
  periodStart?: string;
  periodEnd?: string;
  currency: string;
  openingBalance: number | null;
  closingBalance: number | null;
  validation: unknown;
  transactions: Transaction[];
};
export type Message = {
  id: string;
  role: string;
  content: string;
  sources: { type: string; id: string; label: string }[];
  metadata: { engine?: string; tools?: string[] };
  createdAt: string;
};
export type Conversation = {
  id: string;
  title: string;
  messages: Message[];
  updatedAt: string;
};
export type Report = {
  id: string;
  title: string;
  type: string;
  startDate: string;
  endDate: string;
  currency: string;
  createdAt: string;
  data: unknown;
};
export type Overview = {
  currency: string;
  incoming: number;
  outgoing: number;
  netCashFlow: number;
  invoiceValue: number;
  outstandingValue: number;
  paidInvoices: number;
  outstandingInvoices: number;
  unmatchedTransactions: number;
  flaggedTransactions: number;
  documentCount: number;
  transactionCount: number;
  chart: { date: string; incoming: number; outgoing: number }[];
  categories: { name: string; value: number }[];
  insights: { title: string; description: string; priority: string }[];
  currencies: string[];
};
export type AppData = {
  overview: Overview;
  transactions: Transaction[];
  invoices: Invoice[];
  statements: Statement[];
  documents: Document[];
  matches: Match[];
  findings: Finding[];
  conversations: Conversation[];
  reports: Report[];
  audit: {
    id: string;
    action: string;
    entityType: string;
    createdAt: string;
  }[];
  usage: { model: string; inputTokens: number; outputTokens: number }[];
};
export const sections = [
  "overview",
  "assistant",
  "transactions",
  "invoices",
  "statements",
  "reconciliation",
  "risk",
  "reports",
  "documents",
  "settings",
] as const;
export type Section = (typeof sections)[number];
