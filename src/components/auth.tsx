"use client";
import { useState } from "react";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUpRight,
  Check,
  ChevronLeft,
  Command,
  Layers3,
  Loader2,
  LockKeyhole,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import { api } from "@/lib/client";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
export function Brand({ small = false }: { small?: boolean }) {
  return (
    <div className={`brand ${small ? "brand-small" : ""}`}>
      <span className="brand-mark">
        <svg width="23" height="23" viewBox="0 0 24 24" fill="none">
          <path
            d="M5 19V5H19M5 12H15"
            stroke="currentColor"
            strokeWidth="2.7"
            strokeLinecap="round"
          />
          <path
            d="m14 19 3-3 3 3"
            stroke="currentColor"
            strokeWidth="2"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      </span>
      <span>
        FinSight<span className="brand-ai">AI</span>
      </span>
    </div>
  );
}
export function Auth({
  onAuthenticated,
}: {
  onAuthenticated: () => Promise<void>;
}) {
  const [mode, setMode] = useState<"login" | "register" | "forgot" | "reset">(
    () =>
      typeof window !== "undefined" &&
      new URLSearchParams(window.location.search).has("reset")
        ? "reset"
        : "login",
  );
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(mode);
    setError("");
    setNotice("");
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      const result = await api<{ message?: string }>(
        `/api/auth/${mode}`,
        "POST",
        {
          ...values,
          ...(mode === "reset"
            ? {
                token: new URLSearchParams(window.location.search).get("reset"),
              }
            : {}),
        },
      );
      if (mode === "forgot" || mode === "reset") {
        setNotice(
          result.message ||
            (mode === "forgot"
              ? "If this address has an account, password reset instructions will be sent."
              : "Password updated. You can now sign in."),
        );
        if (mode === "reset") setMode("login");
      } else await onAuthenticated();
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy("");
    }
  }
  async function demo() {
    setBusy("demo");
    setError("");
    try {
      await api("/api/auth/demo", "POST");
      await onAuthenticated();
    } catch (issue) {
      setError((issue as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <main className="auth-page">
      <section className="auth-story">
        <Brand />
        <div className="auth-story-content">
          <div className="eyebrow">
            <span className="live-dot" /> A CLEARER PICTURE OF YOUR FINANCES
          </div>
          <h1>
            Your numbers.
            <br />A new perspective.
          </h1>
          <p>
            Less time connecting the dots.
            <br />
            More confidence in what comes next.
          </p>
          <div
            className="auth-illustration"
            aria-label="Financial workspace illustration"
          >
            <div className="illustration-head">
              <span>
                <Layers3 size={15} /> One connected workspace
              </span>
              <span className="live-dot" />
            </div>
            <div className="illustration-line">
              <span className="transaction-icon in">
                <ArrowDownLeft size={18} />
              </span>
              <span>
                Transactions
                <span className="illustration-sub">
                  Every movement, in context
                </span>
              </span>
              <Check size={17} />
            </div>
            <div className="illustration-line">
              <span className="transaction-icon out">
                <ArrowUpRight size={18} />
              </span>
              <span>
                Invoices & statements
                <span className="illustration-sub">
                  From documents to clarity
                </span>
              </span>
              <Check size={17} />
            </div>
            <div className="illustration-insight">
              <Sparkles size={19} />
              <span>
                Your next insight starts here.
                <small>Ask a question. Get an answer with evidence.</small>
              </span>
            </div>
          </div>
          <div className="auth-features">
            <span>
              <ShieldCheck size={15} /> Workspace-level privacy
            </span>
            <span>
              <LockKeyhole size={15} /> Secure by design
            </span>
          </div>
        </div>
        <div className="auth-copyright">
          © {new Date().getFullYear()} FinSight AI{" "}
          <span>Financial clarity, thoughtfully built.</span>
        </div>
      </section>
      <section className="auth-form-side">
        <div className="auth-mobile-brand">
          <Brand />
        </div>
        <div className="auth-form">
          <div className="eyebrow">YOUR FINANCIAL COMMAND CENTER</div>
          <h2>
            {mode === "register"
              ? "Make room for clarity."
              : mode === "forgot"
                ? "Let’s get you back in."
                : mode === "reset"
                  ? "A fresh start."
                  : "Welcome to FinSight."}
          </h2>
          <p>
            {mode === "register"
              ? "Create your account and bring your finances together."
              : mode === "forgot"
                ? "Enter the email address linked to your account."
                : mode === "reset"
                  ? "Choose a new, secure password for your account."
                  : "Everything you need to see the bigger picture."}
          </p>
          {(mode === "login" || mode === "register") && (
            <>
              <Button
                className="demo-button"
                variant="secondary"
                disabled={!!busy}
                onClick={demo}
              >
                {busy === "demo" ? (
                  <Loader2 className="spin" size={17} />
                ) : (
                  <Sparkles size={17} />
                )}{" "}
                Explore the live demo <ArrowRight size={17} />
              </Button>
              <div className="auth-divider">
                <span />
                or{" "}
                {mode === "register"
                  ? "create an account"
                  : "sign in to your workspace"}
                <span />
              </div>
            </>
          )}
          <form onSubmit={submit}>
            {mode === "register" && (
              <>
                <label>
                  Full name
                  <Input
                    name="name"
                    autoComplete="name"
                    placeholder="Alex Morgan"
                    required
                  />
                </label>
                <label>
                  Workspace name
                  <Input
                    name="workspaceName"
                    placeholder="Your company"
                    required
                  />
                </label>
              </>
            )}
            {mode !== "reset" && (
              <label>
                Email address
                <Input
                  name="email"
                  type="email"
                  autoComplete="email"
                  placeholder="you@company.com"
                  required
                />
              </label>
            )}
            {mode !== "forgot" && (
              <label>
                <span className="label-row">
                  Password
                  {mode === "login" && (
                    <button
                      type="button"
                      className="text-button"
                      onClick={() => {
                        setMode("forgot");
                        setError("");
                      }}
                    >
                      Forgot password?
                    </button>
                  )}
                </span>
                <Input
                  name="password"
                  type="password"
                  autoComplete={
                    mode === "login" ? "current-password" : "new-password"
                  }
                  placeholder={
                    mode === "login"
                      ? "Enter your password"
                      : "At least 12 characters"
                  }
                  minLength={mode === "login" ? 1 : 12}
                  required
                />
              </label>
            )}
            {error && (
              <div className="error-message" role="alert">
                {error}
              </div>
            )}
            {notice && (
              <div className="success-message" role="status">
                {notice}
              </div>
            )}
            <Button type="submit" disabled={!!busy} className="full-width">
              {busy === mode ? <Loader2 className="spin" size={17} /> : null}
              {mode === "login"
                ? "Sign in"
                : mode === "register"
                  ? "Create workspace"
                  : mode === "forgot"
                    ? "Send reset link"
                    : "Update password"}
              <ArrowRight size={16} />
            </Button>
          </form>
          <p className="auth-switch">
            {mode === "login" ? (
              <>
                New to FinSight?{" "}
                <button
                  className="text-button"
                  onClick={() => {
                    setMode("register");
                    setError("");
                  }}
                >
                  Create an account
                </button>
              </>
            ) : (
              <button
                className="text-button"
                onClick={() => {
                  setMode("login");
                  setError("");
                  setNotice("");
                }}
              >
                <ChevronLeft size={14} /> Back to sign in
              </button>
            )}
          </p>
          <div className="auth-demo-note">
            <Command size={15} />
            <span>
              No setup needed. The demo uses an isolated workspace with
              fictional financial data.
            </span>
          </div>
        </div>
        <span className="auth-footer">
          A little intelligence. A lot of perspective.
        </span>
      </section>
    </main>
  );
}
