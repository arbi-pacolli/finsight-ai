"use client";
import { useCallback, useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  ArrowRight,
  Bell,
  BookOpen,
  Check,
  CheckCheck,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Command,
  FileBarChart2,
  FileText,
  FolderClosed,
  LayoutDashboard,
  Landmark,
  Loader2,
  LogOut,
  Menu,
  MessageSquare,
  Search,
  Settings2,
  ShieldAlert,
  Sparkles,
  Upload,
  WalletCards,
  X,
} from "lucide-react";
import { api } from "@/lib/client";
import type { AppData, Section, Session, Transaction } from "@/lib/types";
import { sections } from "@/lib/types";
import { Auth, Brand } from "@/components/auth";
import { AppContext, Badge, Loading } from "@/components/shared";
import { Overview } from "@/components/overview";
import {
  Invoices,
  Statements,
  TransactionDetail,
  Transactions,
} from "@/components/records";
import { Reconciliation, Risk } from "@/components/review";
import { Documents, UploadDialog } from "@/components/documents";
import { Reports } from "@/components/reports";
import { Settings } from "@/components/settings";
import { Assistant } from "@/components/assistant";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
const navigation = [
  { id: "overview", name: "Overview", icon: LayoutDashboard },
  { id: "assistant", name: "AI Assistant", icon: Sparkles },
  { id: "transactions", name: "Transactions", icon: WalletCards },
  { id: "invoices", name: "Invoices", icon: FileText },
  { id: "statements", name: "Bank Statements", icon: Landmark },
  { id: "reconciliation", name: "Reconciliation", icon: CheckCheck },
  { id: "risk", name: "Risk & Anomalies", icon: ShieldAlert },
  { id: "reports", name: "Reports", icon: FileBarChart2 },
  { id: "documents", name: "Documents", icon: FolderClosed },
] as const;
export default function Home() {
  const [session, setSession] = useState<Session | null>(null);
  const [data, setData] = useState<AppData | null>(null);
  const [loading, setLoading] = useState(true);
  const [initialError, setInitialError] = useState("");
  const [currency, setCurrency] = useState("EUR");
  const [section, setSection] = useState<Section>("overview");
  const [recordKey, setRecordKey] = useState("");
  const [mobile, setMobile] = useState(false);
  const [uploadKind, setUploadKind] = useState<string | null>(null);
  const [transaction, setTransaction] = useState<Transaction | null>(null);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<{
    message: string;
    error: boolean;
  } | null>(null);
  const [search, setSearch] = useState(false);
  const [notifications, setNotifications] = useState(false);
  const [profile, setProfile] = useState(false);
  const [help, setHelp] = useState(false);
  const [workspace, setWorkspace] = useState(false);
  const [prompt, setPrompt] = useState("");
  const notify = useCallback((message: string, error = false) => {
    setToast({ message, error });
  }, []);
  const refresh = useCallback(async () => {
    const [current, records] = await Promise.all([
      api<Session>("/api/session"),
      api<AppData>(`/api/data?currency=${encodeURIComponent(currency)}`),
    ]);
    setSession(current);
    setData(records);
  }, [currency]);
  const load = useCallback(async () => {
    setLoading(true);
    setInitialError("");
    try {
      const current = await api<Session>("/api/session");
      setSession(current);
      setCurrency(current.workspace.currency);
      setData(
        await api<AppData>(
          `/api/data?currency=${encodeURIComponent(current.workspace.currency)}`,
        ),
      );
    } catch (error) {
      const message = (error as Error).message;
      if (
        !/unauthorized|authentication|sign in|401|not authenticated/i.test(
          message,
        )
      )
        setInitialError(message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    load();
    const params = new URLSearchParams(window.location.search);
    const selected = params.get("section");
    setRecordKey(params.get("record") || "");
    if (sections.includes(selected as Section)) setSection(selected as Section);
    const pop = () => {
      const currentParams = new URLSearchParams(window.location.search);
      const value = currentParams.get("section");
      setRecordKey(currentParams.get("record") || "");
      setSection(
        sections.includes(value as Section) ? (value as Section) : "overview",
      );
    };
    window.addEventListener("popstate", pop);
    return () => window.removeEventListener("popstate", pop);
  }, [load]);
  useEffect(() => {
    if (session)
      refresh().catch((error) => notify((error as Error).message, true));
  }, [currency]);
  useEffect(() => {
    if (toast) {
      const timer = setTimeout(() => setToast(null), 5500);
      return () => clearTimeout(timer);
    }
  }, [toast]);
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key === "k") {
        event.preventDefault();
        setSearch((value) => !value);
      }
      if (event.key === "Escape") {
        setMobile(false);
        setProfile(false);
        setNotifications(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  const navigate = useCallback((value: Section, initialPrompt?: string) => {
    setSection(value);
    setRecordKey(value === "assistant" ? "" : initialPrompt || "");
    setMobile(false);
    setNotifications(false);
    setProfile(false);
    if (initialPrompt && value === "assistant") setPrompt(initialPrompt);
    window.history.pushState(
      null,
      "",
      `?section=${value}${initialPrompt && value !== "assistant" ? "&record=" + encodeURIComponent(initialPrompt) : ""}`,
    );
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);
  async function mutate(path: string, method: string, body?: unknown) {
    setBusy(true);
    try {
      await api(path, method, body);
      await refresh();
      notify(
        method === "DELETE"
          ? "Removed from your workspace."
          : "Workspace updated.",
      );
      return true;
    } catch (error) {
      notify((error as Error).message, true);
      return false;
    } finally {
      setBusy(false);
    }
  }
  async function viewTransaction(item: Transaction) {
    try {
      setTransaction(await api<Transaction>(`/api/transactions/${item.id}`));
    } catch (error) {
      notify((error as Error).message, true);
    }
  }
  async function logout() {
    try {
      await api("/api/auth/logout", "POST");
      setSession(null);
      setData(null);
      setProfile(false);
    } catch (error) {
      notify((error as Error).message, true);
    }
  }
  if (loading)
    return (
      <div className="initial-loading">
        <Brand />
        <Loading label="A clearer picture is on its way…" />
      </div>
    );
  if (!session)
    return (
      <>
        <Auth onAuthenticated={load} />
        {initialError && (
          <div className="toast toast-error" role="alert">
            {initialError}
            <button onClick={() => setInitialError("")} aria-label="Dismiss">
              <X size={15} />
            </button>
          </div>
        )}
      </>
    );
  if (!data)
    return (
      <div className="initial-loading">
        <Brand />
        <p>{initialError || "Your workspace could not be loaded."}</p>
        <Button onClick={load}>Try again</Button>
      </div>
    );
  const current = navigation.find((item) => item.id === section);
  const findings = data.findings.filter(
    (item) => !["Confirmed", "Dismissed"].includes(item.status),
  );
  const pending = data.invoices.filter(
    (item) => item.status === "Pending Review",
  );
  const context = {
    session,
    data,
    currency,
    setCurrency,
    navigate,
    refresh,
    notify,
    mutate,
    upload: (kind = "document") => setUploadKind(kind),
    transaction: viewTransaction,
    canEdit: session.role !== "VIEWER",
    busy,
  };
  return (
    <AppContext.Provider value={context}>
      <div className="application">
        <AnimatePresence>
          {mobile && (
            <motion.div
              className="sidebar-backdrop"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              onClick={() => setMobile(false)}
            />
          )}
        </AnimatePresence>
        <aside className={`sidebar ${mobile ? "sidebar-open" : ""}`}>
          <div className="sidebar-brand">
            <Brand />
            <button
              className="mobile-close icon-button"
              onClick={() => setMobile(false)}
              aria-label="Close navigation"
            >
              <X size={20} />
            </button>
          </div>
          <button
            className="workspace-switcher"
            onClick={() => setWorkspace(true)}
          >
            <span className="workspace-avatar">
              {session.workspace.name.slice(0, 1)}
            </span>
            <span>
              <strong>{session.workspace.name}</strong>
              <small>
                {session.workspace.isDemo ? "Demo workspace" : "Your workspace"}
              </small>
            </span>
            <ChevronDown size={14} />
          </button>
          <div className="nav-group-label">WORKSPACE</div>
          <nav className="main-nav" aria-label="Main navigation">
            {navigation.map((item, index) => (
              <div key={item.id}>
                {index === 2 && (
                  <div className="nav-group-label nav-group-second">
                    FINANCIAL WORKSPACE
                  </div>
                )}
                {index === 7 && <div className="nav-divider" />}
                <button
                  className={section === item.id ? "active" : ""}
                  onClick={() => navigate(item.id)}
                  aria-current={section === item.id ? "page" : undefined}
                >
                  <item.icon size={18} />
                  <span>{item.name}</span>
                  {item.id === "assistant" && (
                    <span className="nav-ai-badge">AI</span>
                  )}
                  {item.id === "risk" && findings.length > 0 && (
                    <span className="nav-count">{findings.length}</span>
                  )}
                </button>
              </div>
            ))}
          </nav>
          <div className="sidebar-bottom">
            <div className="sidebar-assistant">
              <span className="sidebar-ai-symbol">
                <Sparkles size={18} />
              </span>
              <h3>A little more clarity.</h3>
              <p>
                Your next financial insight is
                <br />
                just a question away.
              </p>
              <button onClick={() => navigate("assistant")}>
                Ask FinSight AI <ArrowRight size={14} />
              </button>
            </div>
            <button
              className={`sidebar-setting ${section === "settings" ? "active" : ""}`}
              onClick={() => navigate("settings")}
            >
              <Settings2 size={17} />
              Settings
            </button>
            <button className="sidebar-setting" onClick={() => setHelp(true)}>
              <CircleHelp size={17} />
              Help & getting started
              <ArrowUpRightSmall />
            </button>
            <div className="sidebar-profile">
              <span className="avatar">{session.user.name.slice(0, 1)}</span>
              <button onClick={() => setProfile(!profile)}>
                <strong>{session.user.name}</strong>
                <small>
                  {session.role === "ADMIN"
                    ? "Workspace admin"
                    : session.role.toLowerCase()}
                </small>
              </button>
              <button
                className="icon-button"
                onClick={() => setProfile(!profile)}
                aria-label="Open profile menu"
              >
                <ChevronDown size={14} />
              </button>
            </div>
          </div>
        </aside>
        <div className="main-shell">
          <header className="topbar">
            <div className="breadcrumb">
              <button
                className="mobile-menu icon-button"
                aria-label="Open navigation"
                onClick={() => setMobile(true)}
              >
                <Menu size={21} />
              </button>
              <span className="breadcrumb-workspace">Workspace</span>
              <ChevronRight size={13} />
              <span>{current?.name || "Settings"}</span>
            </div>
            <div className="topbar-actions">
              <button className="global-search" onClick={() => setSearch(true)}>
                <Search size={16} />
                <span>Search anything…</span>
                <kbd>⌘ K</kbd>
              </button>
              <span className="topbar-divider" />
              <button
                className="icon-button notification-button"
                aria-label="Notifications"
                onClick={() => {
                  setNotifications(!notifications);
                  setProfile(false);
                }}
              >
                <Bell size={18} />
                {findings.length + pending.length > 0 && <i />}
              </button>
              <button
                className="avatar topbar-avatar"
                aria-label="Profile menu"
                onClick={() => {
                  setProfile(!profile);
                  setNotifications(false);
                }}
              >
                {session.user.name.slice(0, 1)}
              </button>
            </div>
          </header>
          {session.workspace.isDemo && (
            <div className="demo-banner">
              <span>
                <span className="demo-pill">DEMO</span> A little preview of
                what’s possible. You’re exploring a private workspace with
                fictional financial data.
              </span>
              <button onClick={logout}>
                Create your workspace <ArrowRight size={13} />
              </button>
            </div>
          )}
          {notifications && (
            <div className="header-popover notifications">
              <div className="popover-heading">
                <h3>Your attention, well placed</h3>
                <button
                  className="icon-button"
                  onClick={() => setNotifications(false)}
                  aria-label="Close notifications"
                >
                  <X size={15} />
                </button>
              </div>
              {session.workspace.settings.notifications === false ? (
                <p className="muted">
                  Workspace notifications are paused in Settings.
                </p>
              ) : (
                <>
                  <button onClick={() => navigate("risk")}>
                    <span className="workflow-icon amber">
                      <ShieldAlert size={18} />
                    </span>
                    <div>
                      <strong>{findings.length} open findings</strong>
                      <small>
                        Review the evidence behind unusual activity.
                      </small>
                    </div>
                    <ChevronRight size={14} />
                  </button>
                  <button onClick={() => navigate("invoices")}>
                    <span className="workflow-icon blue">
                      <FileText size={18} />
                    </span>
                    <div>
                      <strong>{pending.length} invoices awaiting review</strong>
                      <small>Verify extracted values against originals.</small>
                    </div>
                    <ChevronRight size={14} />
                  </button>
                </>
              )}
            </div>
          )}
          {profile && (
            <div className="header-popover profile-menu">
              <strong>{session.user.name}</strong>
              <span>{session.user.email}</span>
              <button onClick={() => navigate("settings")}>
                <Settings2 size={16} /> Account & settings
              </button>
              <button onClick={logout}>
                <LogOut size={16} /> Sign out
              </button>
            </div>
          )}
          <main
            className={`main-content ${section === "assistant" ? "main-chat" : ""}`}
            key={session.workspace.id}
          >
            <AnimatePresence mode="wait">
              <motion.div
                key={`${section}:${recordKey}`}
                initial={{ opacity: 0, y: 5 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.18 }}
              >
                {section === "overview" ? (
                  <Overview />
                ) : section === "assistant" ? (
                  <Assistant
                    initialPrompt={prompt}
                    clearPrompt={() => setPrompt("")}
                  />
                ) : section === "transactions" ? (
                  <Transactions />
                ) : section === "invoices" ? (
                  <Invoices />
                ) : section === "statements" ? (
                  <Statements />
                ) : section === "reconciliation" ? (
                  <Reconciliation />
                ) : section === "risk" ? (
                  <Risk />
                ) : section === "reports" ? (
                  <Reports />
                ) : section === "documents" ? (
                  <Documents />
                ) : (
                  <Settings />
                )}
              </motion.div>
            </AnimatePresence>
          </main>
        </div>
      </div>
      {uploadKind !== null && (
        <UploadDialog
          key={uploadKind}
          kind={uploadKind}
          close={() => setUploadKind(null)}
        />
      )}
      <TransactionDetail
        key={transaction?.id || "none"}
        item={transaction}
        close={() => setTransaction(null)}
      />
      {search && <GlobalSearch close={() => setSearch(false)} />}
      <Dialog
        open={help}
        onOpenChange={setHelp}
        title="A clearer picture starts here"
        description="A few small steps to get your financial workspace working for you."
      >
        <div className="getting-started">
          {[
            [
              "1",
              "Bring your data together",
              "Upload a bank statement and invoices. Use the CSV template for a structured transaction import.",
              "statements",
            ],
            [
              "2",
              "Review what was extracted",
              "Verify invoice fields and statement balances against the originals.",
              "invoices",
            ],
            [
              "3",
              "Connect the dots",
              "Find suggested matches, inspect their evidence, and approve allocations.",
              "reconciliation",
            ],
            [
              "4",
              "Ask a better question",
              "Use your assistant for financial summaries grounded in your workspace.",
              "assistant",
            ],
          ].map(([number, title, description, target]) => (
            <button
              key={number}
              onClick={() => {
                setHelp(false);
                navigate(target as Section);
              }}
            >
              <span>{number}</span>
              <div>
                <strong>{title}</strong>
                <p>{description}</p>
              </div>
              <ArrowRight size={15} />
            </button>
          ))}
        </div>
        <div className="settings-note">
          Use ⌘ K / Ctrl K to search records. Dates are displayed in UTC.
        </div>
      </Dialog>
      <Dialog
        open={workspace}
        onOpenChange={setWorkspace}
        title="Your workspace"
        description="A private home for your financial records."
      >
        <div className="workspace-preview">
          <span className="workspace-avatar">
            {session.workspace.name.slice(0, 1)}
          </span>
          <div>
            <h2>{session.workspace.name}</h2>
            <p>
              {session.workspace.isDemo
                ? "Isolated demo workspace"
                : "Personal financial workspace"}
            </p>
          </div>
          <Badge tone="blue">{session.role}</Badge>
        </div>
        <div className="detail-row">
          <span>Default currency</span>
          <strong>{session.workspace.currency}</strong>
        </div>
        <div className="detail-row">
          <span>Financial documents</span>
          <strong>{data.documents.length}</strong>
        </div>
        <div className="modal-actions">
          <Button
            onClick={() => {
              setWorkspace(false);
              navigate("settings");
            }}
          >
            Manage workspace <ArrowRight size={15} />
          </Button>
        </div>
      </Dialog>
      <AnimatePresence>
        {toast && (
          <motion.div
            className={`toast ${toast.error ? "toast-error" : ""}`}
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 10 }}
            role={toast.error ? "alert" : "status"}
          >
            {toast.error ? <ShieldAlert size={18} /> : <Check size={18} />}
            <span>{toast.message}</span>
            <button
              onClick={() => setToast(null)}
              aria-label="Dismiss notification"
            >
              <X size={15} />
            </button>
          </motion.div>
        )}
      </AnimatePresence>
      {busy && (
        <div className="mutation-indicator">
          <Loader2 className="spin" size={14} /> Updating workspace
        </div>
      )}
    </AppContext.Provider>
  );
}
function ArrowUpRightSmall() {
  return (
    <svg
      width="13"
      height="13"
      viewBox="0 0 24 24"
      stroke="currentColor"
      fill="none"
    >
      <path d="M7 17 17 7M7 7h10v10" />
    </svg>
  );
}
function GlobalSearch({ close }: { close: () => void }) {
  const app = requireContext();
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(false);
  const [results, setResults] = useState<{
    transactions: Transaction[];
    invoices: { id: string; number: string; supplier: string }[];
    documents: { id: string; name: string }[];
  }>({ transactions: [], invoices: [], documents: [] });
  const [error, setError] = useState("");
  useEffect(() => {
    if (!query.trim()) {
      setResults({ transactions: [], invoices: [], documents: [] });
      return;
    }
    let live = true;
    const timer = setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const values = await api<typeof results>(
          `/api/search?q=${encodeURIComponent(query)}`,
        );
        if (live) setResults(values);
      } catch (issue) {
        if (live) setError((issue as Error).message);
      } finally {
        if (live) setLoading(false);
      }
    }, 250);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [query]);
  const total =
    results.transactions.length +
    results.invoices.length +
    results.documents.length;
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title="Search your workspace"
      description="Find transactions, invoices, and documents."
    >
      <div className="global-search-input">
        <Search size={20} />
        <input
          autoFocus
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="A counterparty, invoice number, or file…"
          aria-label="Search all financial records"
        />
      </div>
      {loading ? (
        <Loading label="Searching your workspace…" />
      ) : error ? (
        <div className="error-message">{error}</div>
      ) : !query ? (
        <div className="search-hint">
          <Command size={24} />
          <p>
            A little context goes a long way.
            <br />
            Start typing to find your records.
          </p>
        </div>
      ) : !total ? (
        <div className="search-hint">
          <Search size={24} />
          <p>No records found. Try a different phrase.</p>
        </div>
      ) : (
        <div className="search-results">
          {results.transactions.length > 0 && <h3>Transactions</h3>}
          {results.transactions.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                close();
                app.transaction(item);
              }}
            >
              <WalletCards size={16} />
              <span>
                <strong>
                  {item.sender} → {item.recipient}
                </strong>
                <small>{item.description}</small>
              </span>
              <ArrowRight size={14} />
            </button>
          ))}
          {results.invoices.length > 0 && <h3>Invoices</h3>}
          {results.invoices.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                close();
                app.navigate("invoices", item.id);
              }}
            >
              <FileText size={16} />
              <span>
                <strong>{item.number}</strong>
                <small>{item.supplier}</small>
              </span>
              <ArrowRight size={14} />
            </button>
          ))}
          {results.documents.length > 0 && <h3>Documents</h3>}
          {results.documents.map((item) => (
            <button
              key={item.id}
              onClick={() => {
                close();
                app.navigate("documents", item.id);
              }}
            >
              <FolderClosed size={16} />
              <span>
                <strong>{item.name}</strong>
              </span>
              <ArrowRight size={14} />
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}
import { useApp as requireContext } from "@/components/shared";
