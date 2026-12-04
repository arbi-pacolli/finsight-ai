"use client";
import { useEffect, useRef, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  ArrowDownLeft,
  ArrowRight,
  ArrowUp,
  Check,
  ChevronRight,
  Copy,
  FileText,
  History,
  Loader2,
  MessageSquare,
  Paperclip,
  Plus,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Trash2,
  X,
} from "lucide-react";
import type { Conversation, Document, Message } from "@/lib/types";
import { api } from "@/lib/client";
import { useApp } from "./shared";
import { Button } from "./ui/button";
type MessageSource = Message["sources"][number];
function citationMarkdown(content: string, sources: MessageSource[]) {
  return content.replace(
    /\[(transaction|invoice|document|statement|finding|anomaly):([a-z0-9_-]+)\]/gi,
    (_reference, type: string, id: string) => {
      const index = sources.findIndex(
        (source) =>
          source.type.toLowerCase() === type.toLowerCase() && source.id === id,
      );
      return index >= 0
        ? `[${index + 1}](#finsight-source-${index})`
        : "[source unavailable]";
    },
  );
}
const prompts = [
  {
    title: "Give me the big picture",
    description: "Summarize my financial position",
    icon: Sparkles,
  },
  {
    title: "What needs my attention?",
    description: "Review unusual activity and risks",
    icon: ShieldCheck,
  },
  {
    title: "Help me connect the dots",
    description: "Find unmatched transactions",
    icon: ArrowDownLeft,
  },
  {
    title: "Follow the outstanding invoices",
    description: "Show what is still awaiting payment",
    icon: FileText,
  },
];
export function Assistant({
  initialPrompt,
  clearPrompt,
}: {
  initialPrompt: string;
  clearPrompt: () => void;
}) {
  const app = useApp();
  const [id, setId] = useState<string | null>(null);
  const [prompt, setPrompt] = useState(initialPrompt || "");
  const [busy, setBusy] = useState(false);
  const [pending, setPending] = useState("");
  const [showHistory, setShowHistory] = useState(false);
  const [attachments, setAttachments] = useState<Document[]>([]);
  const [uploading, setUploading] = useState(false);
  const bottom = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const conversation = app.data.conversations.find((item) => item.id === id);
  const messages = conversation?.messages || [];
  function openSource(source: MessageSource) {
    const type = source.type.toLowerCase();
    if (type.includes("transaction")) {
      const record = app.data.transactions.find(
        (item) => item.id === source.id,
      );
      if (record) app.transaction(record);
      else app.navigate("transactions");
    } else if (type.includes("invoice")) app.navigate("invoices", source.id);
    else if (type.includes("finding") || type.includes("anomaly"))
      app.navigate("risk", source.id);
    else if (type.includes("statement")) app.navigate("statements", source.id);
    else app.navigate("documents", source.id);
  }
  useEffect(() => {
    if (initialPrompt) {
      setPrompt(initialPrompt);
      clearPrompt();
      input.current?.focus();
    }
  }, [initialPrompt, clearPrompt]);
  useEffect(() => {
    bottom.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [messages.length, pending]);
  async function send(text = prompt) {
    if (!text.trim() || busy) return;
    setBusy(true);
    setPending(text);
    setPrompt("");
    try {
      let conversationId = id;
      if (!conversationId) {
        const created = await api<Conversation>("/api/conversations", "POST", {
          title: text.slice(0, 70),
        });
        conversationId = created.id;
        setId(created.id);
      }
      const attachmentText = attachments.length
        ? `\n\nUse these workspace documents as context: ${attachments.map((doc) => `${doc.name} (document ${doc.id})`).join(", ")}`
        : "";
      await api(`/api/conversations/${conversationId}/messages`, "POST", {
        prompt: text + attachmentText,
      });
      setAttachments([]);
      await app.refresh();
    } catch (error) {
      app.notify((error as Error).message, true);
      setPrompt(text);
    } finally {
      setBusy(false);
      setPending("");
    }
  }
  async function attach(files: FileList | null) {
    if (!files) return;
    setUploading(true);
    for (const item of Array.from(files)) {
      try {
        const body = new FormData();
        body.set("file", item);
        body.set("kind", "document");
        const doc = await api<Document>("/api/documents", "POST", body);
        setAttachments((current) => [...current, doc]);
        if (doc.error) app.notify(doc.error, true);
      } catch (error) {
        app.notify((error as Error).message, true);
      }
    }
    await app.refresh();
    setUploading(false);
  }
  return (
    <div className="assistant-page">
      <div className="assistant-heading">
        <div className="inline-title">
          <span className="ai-icon">
            <Sparkles size={20} />
          </span>
          <div>
            <h1>AI Assistant</h1>
            <p>Your finances. A thoughtful conversation.</p>
          </div>
        </div>
        <div className="heading-actions">
          <span className="assistant-engine">
            <span className="live-dot" />
            {app.session.capabilities.openai
              ? "OpenAI connected"
              : "Local analysis"}
          </span>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => setShowHistory(!showHistory)}
          >
            <History size={15} /> History
          </Button>
          <Button
            size="sm"
            disabled={busy}
            onClick={() => {
              setId(null);
              setPrompt("");
              setAttachments([]);
            }}
          >
            <Plus size={16} /> New chat
          </Button>
        </div>
      </div>
      <div className="assistant-body">
        {showHistory && (
          <aside className="chat-history">
            <div className="section-title">
              <h3>Your conversations</h3>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => setShowHistory(false)}
                aria-label="Close history"
              >
                <X size={15} />
              </Button>
            </div>
            {app.data.conversations.length ? (
              app.data.conversations.map((item) => (
                <div key={item.id} className={id === item.id ? "active" : ""}>
                  <button
                    disabled={busy}
                    onClick={() => {
                      setId(item.id);
                      setShowHistory(false);
                    }}
                  >
                    <MessageSquare size={15} />
                    <span>{item.title}</span>
                  </button>
                  <button
                    aria-label={`Delete ${item.title}`}
                    disabled={busy}
                    onClick={async () => {
                      if (
                        await app.mutate(
                          `/api/conversations/${item.id}`,
                          "DELETE",
                        )
                      ) {
                        if (id === item.id) setId(null);
                      }
                    }}
                  >
                    <Trash2 size={13} />
                  </button>
                </div>
              ))
            ) : (
              <p className="muted small">
                Your conversations will appear here.
              </p>
            )}
          </aside>
        )}
        <div className="conversation">
          <div className="chat-scroll">
            {!messages.length && !pending ? (
              <div className="chat-welcome">
                <div className="welcome-spark">
                  <Sparkles size={35} />
                  <span />
                </div>
                <div className="eyebrow">
                  A LITTLE INTELLIGENCE. A LOT OF PERSPECTIVE.
                </div>
                <h2>
                  What would you like to
                  <br />
                  understand today?
                </h2>
                <p>
                  Ask about your transactions, invoices, or documents.
                  <br />
                  Let’s turn the details into a clearer picture.
                </p>
                <div className="prompt-grid">
                  {prompts.map((item) => (
                    <button
                      key={item.title}
                      onClick={() => send(item.description)}
                    >
                      <item.icon size={18} />
                      <strong>{item.title}</strong>
                      <span>{item.description}</span>
                      <ArrowUp size={14} />
                    </button>
                  ))}
                </div>
              </div>
            ) : (
              <div className="chat-messages">
                {messages.map((message, index) => (
                  <div
                    className={`chat-message ${message.role}`}
                    key={message.id}
                  >
                    <span
                      className={`message-avatar ${message.role === "assistant" ? "ai-icon" : "avatar"}`}
                    >
                      {message.role === "assistant" ? (
                        <Sparkles size={17} />
                      ) : (
                        app.session.user.name.slice(0, 1)
                      )}
                    </span>
                    <div className="message-content">
                      <div className="message-label">
                        {message.role === "assistant"
                          ? "FinSight AI"
                          : app.session.user.name}
                        <span>
                          {message.role === "assistant"
                            ? message.metadata?.engine || "Financial analysis"
                            : "You"}
                        </span>
                      </div>
                      <div className="markdown">
                        <ReactMarkdown
                          remarkPlugins={[remarkGfm]}
                          components={{
                            a: ({ href, children }) => {
                              const reference = href?.match(
                                /^#finsight-source-(\d+)$/,
                              );
                              const index = reference
                                ? Number(reference[1])
                                : -1;
                              const source = message.sources?.[index];
                              return source ? (
                                <button
                                  type="button"
                                  className="text-button"
                                  style={{
                                    fontSize: "10px",
                                    verticalAlign: "super",
                                    lineHeight: 1,
                                    margin: "0 2px",
                                  }}
                                  title={source.label}
                                  aria-label={`Source ${index + 1}: ${source.label}`}
                                  onClick={() => openSource(source)}
                                >
                                  [{index + 1}]
                                </button>
                              ) : (
                                <a
                                  href={href}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                >
                                  {children}
                                </a>
                              );
                            },
                          }}
                        >
                          {message.role === "assistant"
                            ? citationMarkdown(
                                message.content,
                                message.sources || [],
                              )
                            : message.content}
                        </ReactMarkdown>
                      </div>
                      {message.sources?.length > 0 && (
                        <div className="message-sources">
                          <span>Based on your records</span>
                          {message.sources.map((source, sourceIndex) => (
                            <button
                              key={`${source.id}-${sourceIndex}`}
                              onClick={() => openSource(source)}
                            >
                              <FileText size={12} />[{sourceIndex + 1}]
                              {source.label}
                              <ChevronRight size={12} />
                            </button>
                          ))}
                        </div>
                      )}
                      {message.role === "assistant" && (
                        <div className="message-actions">
                          <button
                            onClick={async () => {
                              try {
                                await navigator.clipboard.writeText(
                                  message.content,
                                );
                                app.notify("Answer copied.");
                              } catch {
                                app.notify(
                                  "Clipboard unavailable in this browser.",
                                  true,
                                );
                              }
                            }}
                          >
                            <Copy size={13} /> Copy
                          </button>
                          {index === messages.length - 1 && (
                            <button
                              disabled={busy}
                              onClick={async () => {
                                setBusy(true);
                                try {
                                  await api(
                                    `/api/conversations/${id}/regenerate`,
                                    "POST",
                                  );
                                  await app.refresh();
                                } catch (error) {
                                  app.notify((error as Error).message, true);
                                } finally {
                                  setBusy(false);
                                }
                              }}
                            >
                              <RotateCcw size={13} /> Regenerate
                            </button>
                          )}
                        </div>
                      )}
                    </div>
                  </div>
                ))}
                {pending && (
                  <div className="chat-message user">
                    <span className="message-avatar avatar">
                      {app.session.user.name.slice(0, 1)}
                    </span>
                    <div className="message-content">
                      <div className="message-label">
                        {app.session.user.name}
                        <span>You</span>
                      </div>
                      <p>{pending}</p>
                    </div>
                  </div>
                )}
                {busy && (
                  <div className="chat-message assistant">
                    <span className="message-avatar ai-icon">
                      <Sparkles size={17} />
                    </span>
                    <div className="thinking">
                      <span />
                      <span />
                      <span />
                      <small>Connecting your financial context…</small>
                    </div>
                  </div>
                )}
                <div ref={bottom} />
              </div>
            )}
          </div>
          <div className="chat-composer-wrap">
            {attachments.length > 0 && (
              <div className="attachment-chips">
                {attachments.map((doc) => (
                  <span key={doc.id}>
                    <FileText size={13} />
                    {doc.name}
                    <button
                      aria-label={`Remove ${doc.name} attachment`}
                      onClick={() =>
                        setAttachments(
                          attachments.filter((item) => item.id !== doc.id),
                        )
                      }
                    >
                      <X size={12} />
                    </button>
                  </span>
                ))}
              </div>
            )}
            <form
              className="chat-composer"
              onSubmit={(event) => {
                event.preventDefault();
                send();
              }}
            >
              <textarea
                ref={input}
                value={prompt}
                onChange={(event) => setPrompt(event.target.value)}
                placeholder="Ask anything about your finances…"
                rows={2}
                aria-label="Ask your financial assistant"
                onKeyDown={(event) => {
                  if (event.key === "Enter" && !event.shiftKey) {
                    event.preventDefault();
                    send();
                  }
                }}
              />
              <div className="composer-toolbar">
                <div>
                  <button
                    type="button"
                    title="Attach a document"
                    aria-label="Attach document"
                    disabled={uploading || busy || !app.canEdit}
                    onClick={() => file.current?.click()}
                  >
                    {uploading ? (
                      <Loader2 size={17} className="spin" />
                    ) : (
                      <Paperclip size={17} />
                    )}
                  </button>
                  <span>Connected to your workspace</span>
                </div>
                <Button
                  type="submit"
                  size="icon"
                  aria-label="Send message"
                  disabled={!prompt.trim() || busy || uploading}
                >
                  <ArrowUp size={19} />
                </Button>
              </div>
              <input
                hidden
                ref={file}
                type="file"
                multiple
                accept=".pdf,.csv,.xlsx,.xls,.docx,.png,.jpg,.jpeg"
                onChange={(event) => attach(event.target.files)}
              />
            </form>
            <div className="composer-note">
              <ShieldCheck size={12} /> AI can make mistakes. Check the source.
              Financial actions always need your approval.
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
