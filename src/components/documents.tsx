"use client";
import { useEffect, useRef, useState } from "react";
import {
  ArrowDownToLine,
  ArrowUpRight,
  CheckCircle2,
  File,
  FileSpreadsheet,
  FileText,
  Folder,
  FolderOpen,
  Image,
  Link2,
  Loader2,
  Plus,
  Search,
  Upload,
  X,
} from "lucide-react";
import type { Document } from "@/lib/types";
import { api, date } from "@/lib/client";
import { Badge, Empty, PageHeading, SearchInput, useApp } from "./shared";
import { Button } from "./ui/button";
import { Card } from "./ui/card";
import { Dialog } from "./ui/dialog";
import { Input } from "./ui/input";
export function UploadDialog({
  kind: initialKind,
  close,
}: {
  kind: string | null;
  close: () => void;
}) {
  const app = useApp();
  const [kind, setKind] = useState(initialKind || "document");
  const [files, setFiles] = useState<File[]>([]);
  const [drag, setDrag] = useState(false);
  const [working, setWorking] = useState(false);
  const [results, setResults] = useState<
    { name: string; status: string; error?: string }[]
  >([]);
  const input = useRef<HTMLInputElement>(null);
  async function upload() {
    setWorking(true);
    setResults([]);
    for (const file of files) {
      try {
        if (file.size > 15 * 1024 * 1024)
          throw new Error("This file exceeds the 15 MB limit.");
        const body = new FormData();
        body.set("file", file);
        body.set("kind", kind);
        const doc = await api<Document>("/api/documents", "POST", body);
        setResults((previous) => [
          ...previous,
          { name: file.name, status: doc.status, error: doc.error },
        ]);
      } catch (error) {
        setResults((previous) => [
          ...previous,
          {
            name: file.name,
            status: "Failed",
            error: (error as Error).message,
          },
        ]);
      }
    }
    setWorking(false);
    await app.refresh();
  }
  function choose(chosen: FileList | null) {
    if (chosen) setFiles((previous) => [...previous, ...Array.from(chosen)]);
  }
  return (
    <Dialog
      open={initialKind !== null}
      onOpenChange={(open) => !open && !working && close()}
      title="Bring your documents into focus"
      description="Add original files to your private workspace. Extracted values stay reviewable."
    >
      <div className="upload-types">
        {[
          ["invoice", "Invoice", "Extract invoice fields"],
          ["statement", "Bank statement", "Import transactions"],
          ["document", "Other document", "Search & ask questions"],
        ].map(([value, label, hint]) => (
          <button
            key={value}
            className={kind === value ? "selected" : ""}
            onClick={() => setKind(value)}
            disabled={working}
          >
            <FileText size={21} />
            <strong>{label}</strong>
            <span>{hint}</span>
          </button>
        ))}
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept=".pdf,.png,.jpg,.jpeg,.webp,.csv,.xlsx,.xls,.docx,.txt"
        onChange={(event) => choose(event.target.files)}
      />
      <button
        className={`upload-dropzone ${drag ? "dragging" : ""}`}
        disabled={working}
        onClick={() => input.current?.click()}
        onDragOver={(event) => {
          event.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(event) => {
          event.preventDefault();
          setDrag(false);
          choose(event.dataTransfer.files);
        }}
      >
        <span className="upload-cloud">
          <Upload size={24} />
        </span>
        <strong>
          Drop your files here, or <span>browse</span>
        </strong>
        <p>PDF, images, CSV, Excel, Word, or text</p>
        <small>Up to 15 MB per file</small>
      </button>
      {kind === "statement" && (
        <div className="upload-help">
          <strong>For the cleanest import, use a CSV.</strong>
          <p>
            Required columns: date, sender, recipient, amount, currency,
            direction. Use ISO dates and incoming / outgoing direction.
          </p>
          <button
            className="text-button"
            onClick={() => {
              const blob = new Blob(
                [
                  "date,sender,recipient,amount,currency,direction,description,reference,category,payment_method,opening_balance,closing_balance,account_number\n2026-01-15,Example Client,Your Business,1250.00,EUR,incoming,Invoice payment,INV-001,Revenue,Bank transfer,0.00,1250.00,DE0000000000\n",
                ],
                { type: "text/csv" },
              );
              const url = URL.createObjectURL(blob);
              const link = document.createElement("a");
              link.href = url;
              link.download = "finsight-statement-template.csv";
              link.click();
              URL.revokeObjectURL(url);
            }}
          >
            <ArrowDownToLine size={14} /> Download CSV template
          </button>
        </div>
      )}
      {files.length > 0 && (
        <div className="upload-file-list">
          {files.map((file, index) => (
            <div key={`${file.name}-${index}`}>
              <File size={16} />
              <span>
                {file.name}
                <small>{(file.size / 1024).toFixed(1)} KB</small>
              </span>
              <Button
                variant="ghost"
                size="icon"
                disabled={working}
                onClick={() => setFiles(files.filter((_, i) => i !== index))}
                aria-label={`Remove ${file.name}`}
              >
                <X size={14} />
              </Button>
            </div>
          ))}
        </div>
      )}
      {results.length > 0 && (
        <div className="upload-results">
          {results.map((result, index) => (
            <div key={index}>
              <div>
                <strong>{result.name}</strong>
                <Badge>{result.status}</Badge>
              </div>
              {result.error && <p className="negative">{result.error}</p>}
            </div>
          ))}
        </div>
      )}
      <div className="modal-actions">
        <Button variant="secondary" disabled={working} onClick={close}>
          {results.length ? "Done" : "Cancel"}
        </Button>
        <Button
          disabled={!files.length || working || !app.canEdit}
          onClick={upload}
        >
          {working ? (
            <Loader2 size={16} className="spin" />
          ) : (
            <Upload size={16} />
          )}{" "}
          {working
            ? "Processing documents…"
            : `Upload ${files.length || ""} ${files.length === 1 ? "file" : "files"}`}
        </Button>
      </div>
    </Dialog>
  );
}
export function Documents() {
  const app = useApp();
  const [query, setQuery] = useState("");
  const [folder, setFolder] = useState("all");
  const [selected, setSelected] = useState<Document | null>(null);
  const [loading, setLoading] = useState(false);
  const folders = Array.from(
    new Set(app.data.documents.map((item) => item.folder)),
  );
  const docs = app.data.documents.filter(
    (item) =>
      (folder === "all" || item.folder === folder) &&
      item.name.toLowerCase().includes(query.toLowerCase()),
  );
  async function open(doc: Document) {
    setLoading(true);
    try {
      setSelected(await api<Document>(`/api/documents/${doc.id}`));
    } catch (error) {
      app.notify((error as Error).message, true);
    } finally {
      setLoading(false);
    }
  }
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("record");
    const doc = app.data.documents.find((item) => item.id === id);
    if (doc) void open(doc);
  }, []);
  return (
    <>
      <PageHeading
        eyebrow="KNOWLEDGE, ALL IN ONE PLACE"
        title="Document library"
        description="A home for your originals. A source of truth for your financial questions."
        actions={
          <Button disabled={!app.canEdit} onClick={() => app.upload()}>
            <Plus size={16} /> Upload documents
          </Button>
        }
      />
      <div className="library-layout">
        <Card className="folder-sidebar">
          <div className="eyebrow">YOUR LIBRARY</div>
          <button
            className={folder === "all" ? "active" : ""}
            onClick={() => setFolder("all")}
          >
            <FolderOpen size={17} />
            All documents<span>{app.data.documents.length}</span>
          </button>
          {folders.map((value) => (
            <button
              key={value}
              className={folder === value ? "active" : ""}
              onClick={() => setFolder(value)}
            >
              <Folder size={17} />
              {value}
              <span>
                {
                  app.data.documents.filter((item) => item.folder === value)
                    .length
                }
              </span>
            </button>
          ))}
          <p>
            Open a document to organize it into a folder or link it to a record.
          </p>
        </Card>
        <Card>
          <div className="table-toolbar">
            <h2>{folder === "all" ? "All documents" : folder}</h2>
            <SearchInput
              value={query}
              onChange={setQuery}
              placeholder="Search files…"
            />
          </div>
          {docs.length ? (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Document</th>
                    <th>Kind</th>
                    <th>Status</th>
                    <th>Added</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {docs.map((doc) => (
                    <tr
                      key={doc.id}
                      onClick={() => open(doc)}
                      tabIndex={0}
                      role="button"
                      aria-label={`Preview ${doc.name}`}
                      onKeyDown={(event) => event.key === "Enter" && open(doc)}
                    >
                      <td>
                        <div className="transaction-name">
                          <span className="file-icon">
                            <FileText size={19} />
                          </span>
                          <div>
                            <strong>{doc.name}</strong>
                            <small>
                              {(doc.size / 1024).toFixed(1)} KB · {doc.folder}
                            </small>
                          </div>
                        </div>
                      </td>
                      <td className="capitalize">{doc.kind}</td>
                      <td>
                        <Badge>{doc.status}</Badge>
                      </td>
                      <td className="muted nowrap">{date(doc.createdAt)}</td>
                      <td>
                        <ArrowUpRight size={15} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <Empty
              title="A little less searching"
              description="Upload documents to keep their originals and extracted knowledge together."
              action={
                <Button onClick={() => app.upload()} disabled={!app.canEdit}>
                  Add a document
                </Button>
              }
            />
          )}
        </Card>
      </div>
      {loading && (
        <div className="floating-loading">
          <Loader2 className="spin" size={17} /> Opening document…
        </div>
      )}
      {selected && (
        <DocumentDetail doc={selected} close={() => setSelected(null)} />
      )}
    </>
  );
}
function DocumentDetail({ doc, close }: { doc: Document; close: () => void }) {
  const app = useApp();
  const [tab, setTab] = useState("text");
  const [previewError, setPreviewError] = useState(false);
  async function save(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = Object.fromEntries(new FormData(event.currentTarget));
    const body = Object.fromEntries(
      Object.entries(values).filter(([, value]) => !!value),
    );
    if (await app.mutate(`/api/documents/${doc.id}`, "PATCH", body)) close();
  }
  return (
    <Dialog
      open
      onOpenChange={(open) => !open && close()}
      title={doc.name}
      description={`${doc.mimeType} · ${(doc.size / 1024).toFixed(1)} KB · ${date(doc.createdAt)}`}
      wide
    >
      <div className="document-detail-top">
        <Badge>{doc.status}</Badge>
        <a
          href={`/api/documents/${doc.id}/file?download=1`}
          className="button button-secondary"
        >
          <ArrowDownToLine size={15} /> Download original
        </a>
      </div>
      {doc.error && <div className="warning-message">{doc.error}</div>}
      <div className="tabs document-tabs">
        <button
          className={tab === "text" ? "active" : ""}
          onClick={() => setTab("text")}
        >
          Extracted text
        </button>
        {(doc.mimeType.startsWith("image/") ||
          doc.mimeType === "application/pdf") && (
          <button
            className={tab === "original" ? "active" : ""}
            onClick={() => setTab("original")}
          >
            Original preview
          </button>
        )}
        <button
          className={tab === "organize" ? "active" : ""}
          onClick={() => setTab("organize")}
        >
          Organize & link
        </button>
      </div>
      {tab === "text" && (
        <pre className="document-text">
          {doc.extractedText ||
            "No text has been extracted. Download the original to inspect its contents."}
        </pre>
      )}
      {tab === "original" && (
        <>
          {doc.mimeType === "application/pdf" && (
            <p className="muted">
              First page preview. Download the original to view every page.
            </p>
          )}
          {previewError ? (
            <div className="warning-message">
              The preview could not be loaded. Download the original to inspect
              this document.
            </div>
          ) : (
            <img
              className="document-image"
              alt={doc.name}
              src={
                doc.mimeType === "application/pdf"
                  ? `/api/documents/${doc.id}/preview`
                  : `/api/documents/${doc.id}/file?inline=1`
              }
              onError={() => setPreviewError(true)}
            />
          )}
        </>
      )}
      {tab === "organize" && (
        <form onSubmit={save}>
          <label>
            Folder
            <Input
              name="folder"
              defaultValue={doc.folder}
              required
              placeholder="e.g. Operations / 2026"
            />
          </label>
          <label>
            Link to transaction
            <select className="select" name="transactionId">
              <option value="">Keep current link</option>
              {app.data.transactions.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.reference || item.externalId} · {item.description}
                </option>
              ))}
            </select>
          </label>
          <label>
            Link to invoice
            <select className="select" name="invoiceId">
              <option value="">Keep current link</option>
              {app.data.invoices.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.number} · {item.supplier}
                </option>
              ))}
            </select>
          </label>
          <div className="modal-actions">
            <Button type="submit" disabled={app.busy || !app.canEdit}>
              <Link2 size={15} /> Save organization
            </Button>
          </div>
        </form>
      )}
    </Dialog>
  );
}
