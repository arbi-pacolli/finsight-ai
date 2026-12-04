"use client";
import { useState } from "react";
import {
  Bell,
  BrainCircuit,
  Check,
  CheckCircle2,
  Database,
  KeyRound,
  LockKeyhole,
  Mail,
  Save,
  Shield,
  SlidersHorizontal,
  Trash2,
  UserRound,
} from "lucide-react";
import { api, date } from "@/lib/client";
import { decimals, money, toMinor } from "@/lib/utils";
import { Badge, PageHeading, useApp } from "./shared";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog } from "./ui/dialog";
import { Input } from "./ui/input";
export function Settings() {
  const app = useApp();
  const [tab, setTab] = useState("general");
  const [remove, setRemove] = useState(false);
  const [confirmation, setConfirmation] = useState("");
  const [resetBusy, setResetBusy] = useState(false);
  const config = app.session.workspace.settings;
  const admin = app.session.role === "ADMIN";
  async function saveGeneral(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await app.mutate(
      "/api/settings",
      "PATCH",
      Object.fromEntries(new FormData(event.currentTarget)),
    );
  }
  async function saveRules(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    try {
      await app.mutate("/api/settings", "PATCH", {
        settings: {
          largeAmount: toMinor(String(values.largeAmount), app.currency),
          duplicateDays: Number(values.duplicateDays),
          frequencyThreshold: Number(values.frequencyThreshold),
          notifications: values.notifications === "on",
        },
      });
    } catch (error) {
      app.notify((error as Error).message, true);
    }
  }
  return (
    <>
      <PageHeading
        eyebrow="MAKE IT YOURS"
        title="Settings"
        description="Your workspace, your preferences, your peace of mind."
      />
      <div className="settings-layout">
        <Card className="settings-nav">
          {[
            { id: "general", label: "General", icon: UserRound },
            { id: "rules", label: "Review rules", icon: SlidersHorizontal },
            { id: "security", label: "Security & privacy", icon: Shield },
            { id: "usage", label: "AI & usage", icon: BrainCircuit },
            { id: "activity", label: "Activity log", icon: Database },
          ].map((item) => (
            <button
              key={item.id}
              className={tab === item.id ? "active" : ""}
              onClick={() => setTab(item.id)}
            >
              <item.icon size={17} />
              {item.label}
            </button>
          ))}
        </Card>
        <div className="settings-content">
          {tab === "general" && (
            <Card>
              <div className="panel-heading">
                <div>
                  <h2>Profile & workspace</h2>
                  <p>A few details that make this space yours.</p>
                </div>
                <Badge tone="blue">{app.session.role}</Badge>
              </div>
              <form className="settings-form" onSubmit={saveGeneral}>
                <div className="profile-preview">
                  <span className="avatar avatar-large">
                    {app.session.user.name.slice(0, 1)}
                  </span>
                  <div>
                    <h3>{app.session.user.name}</h3>
                    <span>{app.session.user.email}</span>
                  </div>
                </div>
                <div className="form-grid">
                  <label>
                    Full name
                    <Input
                      name="name"
                      defaultValue={app.session.user.name}
                      required
                      disabled={!admin}
                    />
                  </label>
                  <label>
                    Email address
                    <Input value={app.session.user.email} readOnly />
                  </label>
                  <label>
                    Workspace name
                    <Input
                      name="workspaceName"
                      defaultValue={app.session.workspace.name}
                      required
                      disabled={!admin}
                    />
                  </label>
                  <label>
                    Default currency
                    <select
                      name="currency"
                      className="select"
                      defaultValue={app.session.workspace.currency}
                      disabled={!admin}
                    >
                      {Array.from(
                        new Set([
                          app.session.workspace.currency,
                          "EUR",
                          "USD",
                          "GBP",
                          "CHF",
                          "JPY",
                          "CAD",
                          "AUD",
                        ]),
                      ).map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  </label>
                </div>
                <div className="settings-note">
                  Currency selection changes your default view. Original
                  transaction currencies are preserved.
                </div>
                <div className="settings-actions">
                  <Button type="submit" disabled={app.busy || !admin}>
                    <Save size={16} /> Save changes
                  </Button>
                </div>
              </form>
            </Card>
          )}
          {tab === "rules" && (
            <Card>
              <div className="panel-heading">
                <div>
                  <h2>Anomaly review rules</h2>
                  <p>
                    Set the thresholds that decide what deserves a second look.
                  </p>
                </div>
              </div>
              <form className="settings-form" onSubmit={saveRules}>
                <div className="form-grid">
                  <label>
                    Large payment threshold · {app.currency}
                    <Input
                      name="largeAmount"
                      type="number"
                      min="1"
                      step="any"
                      defaultValue={
                        Number(config.largeAmount || 500000) /
                        10 ** decimals(app.currency)
                      }
                      required
                      disabled={!admin}
                    />
                  </label>
                  <label>
                    Duplicate detection window (days)
                    <Input
                      name="duplicateDays"
                      type="number"
                      min="0"
                      max="90"
                      defaultValue={Number(config.duplicateDays || 3)}
                      required
                      disabled={!admin}
                    />
                  </label>
                  <label>
                    Unusual payment frequency threshold
                    <Input
                      name="frequencyThreshold"
                      type="number"
                      min="2"
                      max="1000"
                      defaultValue={Number(config.frequencyThreshold || 4)}
                      required
                      disabled={!admin}
                    />
                  </label>
                </div>
                <label className="toggle-row">
                  <span>
                    <strong>Workspace notifications</strong>
                    <small>Show new findings and items awaiting review.</small>
                  </span>
                  <input
                    name="notifications"
                    type="checkbox"
                    defaultChecked={config.notifications !== false}
                    disabled={!admin}
                  />
                </label>
                <div className="settings-note">
                  Save your rules, then run a scan in Risk & anomalies. Findings
                  retain their evidence for review.
                </div>
                <div className="settings-actions">
                  <Button type="submit" disabled={app.busy || !admin}>
                    <Save size={16} /> Save rules
                  </Button>
                </div>
              </form>
            </Card>
          )}
          {tab === "security" && (
            <>
              <Card>
                <div className="panel-heading">
                  <div>
                    <h2>Security & access</h2>
                    <p>
                      Built around workspace boundaries and explicit decisions.
                    </p>
                  </div>
                  <LockKeyhole size={20} />
                </div>
                <div className="settings-form">
                  <div className="security-item">
                    <Shield size={20} />
                    <div>
                      <strong>Workspace-scoped access</strong>
                      <p>
                        Every financial record belongs to your workspace. Your
                        current role is {app.session.role.toLowerCase()}.
                      </p>
                    </div>
                    <CheckCircle2 className="positive" size={18} />
                  </div>
                  <div className="security-item">
                    <KeyRound size={20} />
                    <div>
                      <strong>Password reset</strong>
                      <p>
                        {app.session.capabilities.email
                          ? "Receive a secure link at your account email."
                          : "Email delivery is not configured in this environment."}
                      </p>
                    </div>
                    <Button
                      variant="secondary"
                      size="sm"
                      disabled={resetBusy || app.session.user.isDemo}
                      onClick={async () => {
                        setResetBusy(true);
                        try {
                          const result = await api<{ message: string }>(
                            "/api/auth/forgot",
                            "POST",
                            { email: app.session.user.email },
                          );
                          app.notify(
                            result.message || "Reset instructions requested.",
                          );
                        } catch (error) {
                          app.notify((error as Error).message, true);
                        } finally {
                          setResetBusy(false);
                        }
                      }}
                    >
                      Reset password
                    </Button>
                  </div>
                  <div className="security-item">
                    <BrainCircuit size={20} />
                    <div>
                      <strong>AI has read-only financial access</strong>
                      <p>
                        The assistant can analyze and explain. Financial
                        approvals stay with you.
                      </p>
                    </div>
                    <CheckCircle2 className="positive" size={18} />
                  </div>
                </div>
              </Card>
              <Card className="danger-panel">
                <div>
                  <h2>Delete workspace data</h2>
                  <p>
                    Permanently remove financial records, documents, reports and
                    conversations. Your account and workspace remain.
                  </p>
                </div>
                <Button
                  variant="danger"
                  disabled={!admin}
                  onClick={() => setRemove(true)}
                >
                  <Trash2 size={15} /> Delete data
                </Button>
              </Card>
            </>
          )}
          {tab === "usage" && (
            <Card>
              <div className="panel-heading">
                <div>
                  <h2>AI & usage</h2>
                  <p>Know what powers your insights.</p>
                </div>
                <Badge
                  tone={app.session.capabilities.openai ? "green" : "amber"}
                >
                  {app.session.capabilities.openai
                    ? "OpenAI connected"
                    : "Local analysis mode"}
                </Badge>
              </div>
              <div className="settings-form">
                <div className="info-banner">
                  <BrainCircuit size={23} />
                  <div>
                    <strong>
                      {app.session.capabilities.openai
                        ? app.session.capabilities.model
                        : "Deterministic local assistant"}
                    </strong>
                    <p>
                      {app.session.capabilities.openai
                        ? "Read-only tools analyze your workspace and retrieve document evidence."
                        : "No API key is configured. The assistant uses deterministic financial tools and labels its limitations."}
                    </p>
                  </div>
                </div>
                <div className="mini-stats">
                  <Card>
                    <span>Recorded calls</span>
                    <strong>{app.data.usage.length}</strong>
                  </Card>
                  <Card>
                    <span>Input tokens</span>
                    <strong>
                      {app.data.usage
                        .reduce((sum, item) => sum + item.inputTokens, 0)
                        .toLocaleString()}
                    </strong>
                  </Card>
                  <Card>
                    <span>Output tokens</span>
                    <strong>
                      {app.data.usage
                        .reduce((sum, item) => sum + item.outputTokens, 0)
                        .toLocaleString()}
                    </strong>
                  </Card>
                </div>
                <div className="detail-row">
                  <span>Email integration</span>
                  <Badge
                    tone={app.session.capabilities.email ? "green" : "amber"}
                  >
                    {app.session.capabilities.email
                      ? "Configured"
                      : "Not configured"}
                  </Badge>
                </div>
                <p className="settings-note">
                  Integration credentials are managed by the server
                  administrator. Secret values are never displayed here.
                </p>
              </div>
            </Card>
          )}
          {tab === "activity" && (
            <Card>
              <div className="panel-heading">
                <div>
                  <h2>Workspace activity</h2>
                  <p>
                    A traceable record of changes and approvals. Dates shown in
                    UTC.
                  </p>
                </div>
              </div>
              <div className="audit-list">
                {app.data.audit.length ? (
                  app.data.audit.map((item) => (
                    <div key={item.id}>
                      <span className="audit-dot" />
                      <div>
                        <strong>{item.action.replace(/[._]/g, " ")}</strong>
                        <span>{item.entityType}</span>
                      </div>
                      <time>{date(item.createdAt)}</time>
                    </div>
                  ))
                ) : (
                  <p className="muted">Workspace actions will appear here.</p>
                )}
              </div>
            </Card>
          )}
        </div>
      </div>
      {remove && (
        <Dialog
          open
          onOpenChange={setRemove}
          title="Delete all workspace data?"
          description="This permanently removes the financial data in this workspace. This action cannot be undone."
        >
          <label>
            Type DELETE MY WORKSPACE DATA to continue
            <Input
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              placeholder="DELETE MY WORKSPACE DATA"
            />
          </label>
          <div className="modal-actions">
            <Button variant="secondary" onClick={() => setRemove(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={confirmation !== "DELETE MY WORKSPACE DATA" || app.busy}
              onClick={async () => {
                if (await app.mutate("/api/data", "DELETE", { confirmation })) {
                  setRemove(false);
                  setConfirmation("");
                }
              }}
            >
              Permanently delete data
            </Button>
          </div>
        </Dialog>
      )}
    </>
  );
}
