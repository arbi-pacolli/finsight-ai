"use client";
import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  CalendarDays,
  CheckCheck,
  ChevronDown,
  CircleDollarSign,
  FileClock,
  FileText,
  Plus,
  Sparkles,
  Upload,
  Wallet,
} from "lucide-react";
import { money } from "@/lib/utils";
import { date, incoming } from "@/lib/client";
import { Badge, Empty, PageHeading, TransactionsTable, useApp } from "./shared";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
const colors = ["#3b82f6", "#14b8a6", "#8b5cf6", "#f59e0b", "#64748b"];
export function Overview() {
  const app = useApp();
  const { overview: value } = app.data;
  const [range, setRange] = useState("all");
  const [breakdown, setBreakdown] = useState("category");
  const monthly = new Map<
    string,
    { date: string; incoming: number; outgoing: number }
  >();
  for (const point of value.chart) {
    const month = `${point.date.slice(0, 7)}-01`;
    const entry = monthly.get(month) || {
      date: month,
      incoming: 0,
      outgoing: 0,
    };
    entry.incoming += point.incoming;
    entry.outgoing += point.outgoing;
    monthly.set(month, entry);
  }
  const chart =
    range === "all"
      ? Array.from(monthly.values())
      : value.chart.slice(-Number(range));
  const sorted = [...app.data.transactions]
    .filter((item) => item.currency === app.currency)
    .sort((a, b) => b.date.localeCompare(a.date));
  const grouped = new Map<string, number>();
  if (breakdown !== "category") {
    for (const transaction of app.data.transactions) {
      if (
        breakdown !== "currency" &&
        (transaction.currency !== app.currency ||
          incoming(transaction.direction))
      )
        continue;
      const key =
        breakdown === "currency"
          ? transaction.currency
          : breakdown === "merchant"
            ? transaction.recipient
            : transaction.paymentMethod;
      grouped.set(
        key || "Unspecified",
        (grouped.get(key || "Unspecified") || 0) +
          (breakdown === "currency" ? 1 : transaction.amount),
      );
    }
  }
  const distribution =
    breakdown === "category"
      ? value.categories
      : Array.from(grouped, ([name, value]) => ({ name, value })).sort(
          (a, b) => b.value - a.value,
        );
  const categories =
    distribution.length > 5
      ? [
          ...distribution.slice(0, 4),
          {
            name: "Other",
            value: distribution
              .slice(4)
              .reduce((sum, item) => sum + item.value, 0),
          },
        ]
      : distribution;
  const totalExpenses = distribution.reduce((sum, item) => sum + item.value, 0);
  const openFindings = app.data.findings.filter(
    (item) => !["Confirmed", "Dismissed"].includes(item.status),
  );
  const cards = [
    {
      title: "Total income",
      amount: value.incoming,
      icon: ArrowDownLeft,
      className: "in",
      note: "Money into your workspace",
      detail: "Incoming payments",
    },
    {
      title: "Total expenses",
      amount: value.outgoing,
      icon: ArrowUpRight,
      className: "out",
      note: "Money out of your workspace",
      detail: "Outgoing payments",
    },
    {
      title: "Net cash flow",
      amount: value.netCashFlow,
      icon: Wallet,
      className: "blue",
      note: "Income minus expenses",
      detail: "Your financial position",
    },
    {
      title: "Outstanding invoices",
      amount: value.outstandingValue,
      icon: FileClock,
      className: "amber",
      note: `${value.outstandingInvoices} invoices awaiting payment`,
      detail: "Keep an eye on these",
    },
  ];
  return (
    <>
      <PageHeading
        eyebrow="THE BIG PICTURE"
        title="Financial overview"
        description="Your finances, connected. Your next move, clearer."
        actions={
          <>
            <select
              className="select"
              aria-label="Overview currency"
              value={app.currency}
              onChange={(event) => app.setCurrency(event.target.value)}
            >
              {Array.from(new Set([app.currency, ...value.currencies])).map(
                (currency) => (
                  <option key={currency}>{currency}</option>
                ),
              )}
            </select>
            <Button variant="secondary" onClick={() => app.navigate("reports")}>
              <CalendarDays size={15} /> All time <ChevronDown size={13} />
            </Button>
            <Button onClick={() => app.upload()} disabled={!app.canEdit}>
              <Plus size={16} /> Upload documents
            </Button>
          </>
        }
      />
      <div className="overview-intro">
        <span className="live-dot" /> Live workspace data{" "}
        <span className="intro-separator">/</span> All amounts in {app.currency}
        <span className="overview-record-count">
          {value.transactionCount} transactions analyzed
        </span>
      </div>
      <div className="stat-grid">
        {cards.map((card) => (
          <Card className="stat-card" key={card.title}>
            <div className="stat-top">
              <span>{card.title}</span>
              <span className={`stat-icon ${card.className}`}>
                <card.icon size={17} />
              </span>
            </div>
            <div className="stat-value">{money(card.amount, app.currency)}</div>
            <div className="stat-bottom">
              <span className={card.className === "in" ? "positive" : ""}>
                {card.note}
              </span>
              <span className="stat-spark">
                {card.className === "in"
                  ? "↗"
                  : card.className === "out"
                    ? "↗"
                    : card.className === "blue"
                      ? "⌁"
                      : "◷"}
              </span>
            </div>
          </Card>
        ))}
      </div>
      <div
        className="supporting-metrics"
        aria-label="Additional workspace metrics"
      >
        <button onClick={() => app.navigate("invoices")}>
          <span>
            Total invoice value <small>{app.currency}</small>
          </span>
          <strong>{money(value.invoiceValue, app.currency)}</strong>
        </button>
        <button onClick={() => app.navigate("invoices")}>
          <span>
            Paid invoices <small>{app.currency}</small>
          </span>
          <strong>
            {value.paidInvoices}
            <ArrowRight size={12} />
          </strong>
        </button>
        <button onClick={() => app.navigate("reconciliation")}>
          <span>
            Unmatched transactions <small>{app.currency}</small>
          </span>
          <strong>
            {value.unmatchedTransactions}
            <ArrowRight size={12} />
          </strong>
        </button>
        <button onClick={() => app.navigate("risk")}>
          <span>
            Flagged transactions <small>{app.currency}</small>
          </span>
          <strong>
            {value.flaggedTransactions}
            <ArrowRight size={12} />
          </strong>
        </button>
        <button onClick={() => app.navigate("documents")}>
          <span>
            Total documents <small>All workspace</small>
          </span>
          <strong>
            {value.documentCount}
            <ArrowRight size={12} />
          </strong>
        </button>
      </div>
      <div className="dashboard-main-grid">
        <Card className="cashflow-panel">
          <div className="panel-heading">
            <div>
              <h2>Cash flow</h2>
              <p>A little perspective on what comes in and goes out.</p>
            </div>
            <select
              className="select select-small"
              value={range}
              aria-label="Chart date range"
              onChange={(event) => setRange(event.target.value)}
            >
              <option value="all">Monthly totals</option>
              <option value="30">Last 30 points</option>
              <option value="7">Last 7 points</option>
            </select>
          </div>
          <div className="chart-legend">
            <span>
              <i style={{ background: "#3b82f6" }} />
              Income
            </span>
            <span>
              <i style={{ background: "#14b8a6" }} />
              Expenses
            </span>
            <span className="chart-unit">{app.currency}</span>
          </div>
          {chart.length ? (
            <div className="cashflow-chart">
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart
                  data={chart}
                  margin={{ top: 12, right: 12, left: -6, bottom: 0 }}
                >
                  <defs>
                    <linearGradient id="income" x1="0" y1="0" x2="0" y2="1">
                      <stop
                        offset="0%"
                        stopColor="#3b82f6"
                        stopOpacity={0.22}
                      />
                      <stop offset="95%" stopColor="#3b82f6" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="expenses" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="#14b8a6" stopOpacity={0.1} />
                      <stop offset="95%" stopColor="#14b8a6" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid
                    vertical={false}
                    stroke="#202b38"
                    strokeDasharray="3 5"
                  />
                  <XAxis
                    dataKey="date"
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#788699", fontSize: 11 }}
                    minTickGap={45}
                    tickFormatter={(value) => {
                      const parsed = new Date(value);
                      return Number.isNaN(parsed.getTime())
                        ? value
                        : parsed.toLocaleDateString("en-GB", {
                            month: "short",
                            day: "numeric",
                            timeZone: "UTC",
                          });
                    }}
                  />
                  <YAxis
                    axisLine={false}
                    tickLine={false}
                    tick={{ fill: "#788699", fontSize: 11 }}
                    tickFormatter={(amount) =>
                      money(amount, app.currency).replace(/\.00$/, "")
                    }
                    width={78}
                  />
                  <Tooltip
                    contentStyle={{
                      background: "#151e29",
                      border: "1px solid #253244",
                      borderRadius: 10,
                      fontSize: 12,
                      color: "#f8fafc",
                    }}
                    formatter={(amount, name) => [
                      money(Number(amount), app.currency),
                      name === "incoming" ? "Income" : "Expenses",
                    ]}
                  />
                  <Area
                    isAnimationActive={false}
                    type="monotone"
                    dataKey="incoming"
                    stroke="#4b91ff"
                    strokeWidth={2.5}
                    fill="url(#income)"
                  />
                  <Area
                    isAnimationActive={false}
                    type="monotone"
                    dataKey="outgoing"
                    stroke="#14b8a6"
                    strokeWidth={2}
                    fill="url(#expenses)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            </div>
          ) : (
            <Empty
              title="Your cash flow starts here"
              description="Import a statement to see income and expenses over time."
            />
          )}
          <div className="chart-footer">
            <span>
              <CircleDollarSign size={14} /> Based on your recorded transactions
            </span>
            <button
              className="text-button"
              onClick={() => app.navigate("transactions")}
            >
              Explore transactions <ArrowRight size={13} />
            </button>
          </div>
        </Card>
        <Card className="insight-panel">
          <div className="panel-heading">
            <div className="inline-title">
              <span className="ai-icon">
                <Sparkles size={17} />
              </span>
              <h2>AI insights</h2>
            </div>
            <span className="small-chip">For you</span>
          </div>
          <p className="insight-intro">
            A second set of eyes on your finances.
          </p>
          <div className="insight-list">
            {value.insights.length ? (
              value.insights.slice(0, 3).map((insight, index) => (
                <button
                  className="insight-item"
                  key={index}
                  onClick={() =>
                    app.navigate(
                      "assistant",
                      `Explain this financial insight: ${insight.title}. ${insight.description}`,
                    )
                  }
                >
                  <span className={`insight-dot dot-${index}`} />
                  <div>
                    <h3>{insight.title}</h3>
                    <p>{insight.description}</p>
                  </div>
                  <ArrowUpRight size={14} />
                </button>
              ))
            ) : (
              <div className="muted small">
                Add financial data to uncover patterns and useful next steps.
              </div>
            )}
          </div>
          <Button
            variant="secondary"
            className="insight-cta"
            onClick={() => app.navigate("assistant")}
          >
            <Sparkles size={15} /> Ask your AI assistant{" "}
            <ArrowRight size={15} />
          </Button>
          <span className="insight-fine">
            Evidence first. You stay in control.
          </span>
        </Card>
      </div>
      <div className="dashboard-secondary-grid">
        <Card>
          <div className="panel-heading">
            <div>
              <h2>Recent transactions</h2>
              <p>The latest movements in your workspace.</p>
            </div>
            <button
              className="text-button"
              onClick={() => app.navigate("transactions")}
            >
              View all <ArrowRight size={14} />
            </button>
          </div>
          <TransactionsTable transactions={sorted.slice(0, 5)} compact />
          <div className="recent-footer">
            <span className="live-dot" /> Synced with your workspace{" "}
            <span>
              {sorted.length
                ? `Latest activity ${date(sorted[0].date)}`
                : "Ready for your first import"}
            </span>
          </div>
        </Card>
        <Card className="expense-panel">
          <div className="panel-heading">
            <div>
              <h2>
                {breakdown === "currency"
                  ? "Currency distribution"
                  : "Expense breakdown"}
              </h2>
              <p>
                {breakdown === "currency"
                  ? "Activity across your workspace."
                  : "Where your money goes."}
              </p>
            </div>
            <select
              className="select select-small"
              value={breakdown}
              aria-label="Distribution grouping"
              onChange={(event) => setBreakdown(event.target.value)}
            >
              <option value="category">Category</option>
              <option value="merchant">Merchant</option>
              <option value="method">Payment method</option>
              <option value="currency">Currency</option>
            </select>
          </div>
          <div className="expense-total">
            {breakdown === "currency"
              ? totalExpenses.toLocaleString()
              : money(value.outgoing, app.currency)}
            <span>
              {breakdown === "currency"
                ? "Transactions · all currencies, counted separately"
                : `Total expenses · ${app.currency}`}
            </span>
          </div>
          {categories.length ? (
            <>
              <div className="expense-stacked">
                {categories.map((category, index) => (
                  <span
                    key={category.name}
                    style={{
                      background: colors[index],
                      flex: category.value || 1,
                    }}
                    title={`${category.name}: ${breakdown === "currency" ? `${category.value} transactions` : money(category.value, app.currency)}`}
                  />
                ))}
              </div>
              <div className="expense-categories">
                {categories.map((category, index) => (
                  <div key={category.name}>
                    <span>
                      <i style={{ background: colors[index] }} />
                      {category.name}
                    </span>
                    <strong>
                      {breakdown === "currency" ? `${category.value} · ` : ""}
                      {totalExpenses
                        ? Math.round((category.value / totalExpenses) * 100)
                        : 0}
                      %
                    </strong>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <Empty
              title="No expenses yet"
              description="Your expense categories will appear here."
            />
          )}
          <button
            className="text-button expense-link"
            onClick={() => app.navigate("reports")}
          >
            See the full picture <ArrowRight size={14} />
          </button>
        </Card>
      </div>
      <div className="workflow-grid">
        <button onClick={() => app.navigate("reconciliation")}>
          <span className="workflow-icon blue">
            <CheckCheck size={19} />
          </span>
          <div>
            <strong>Bring everything into balance</strong>
            <p>
              {value.unmatchedTransactions} transactions ready for
              reconciliation
            </p>
          </div>
          <ArrowRight size={17} />
        </button>
        <button onClick={() => app.navigate("risk")}>
          <span className="workflow-icon amber">
            <FileText size={19} />
          </span>
          <div>
            <strong>A closer look, where it counts</strong>
            <p>{openFindings.length} findings to review in your workspace</p>
          </div>
          <ArrowRight size={17} />
        </button>
      </div>
      <footer className="workspace-footer">
        <span>
          <Shield /> Your workspace. Your data. Your decisions.
        </span>
        <span>Made for a clearer financial future.</span>
      </footer>
    </>
  );
}
function Shield() {
  return (
    <svg
      width="12"
      height="12"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
    >
      <path d="m12 3 8 4v6c0 5-8 9-8 9s-8-4-8-9V7l8-4Z" />
      <path d="m8 12 3 3 5-5" />
    </svg>
  );
}
