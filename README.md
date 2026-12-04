# FinSight AI

A financial intelligence workspace with a conversational assistant, private document processing, transaction analysis, human-approved reconciliation, and explainable findings. All dashboard numbers come from stored records. Demo workspaces are clearly labeled fictional and isolated per visitor.

## Stack

Next.js 16 App Router, React 19, TypeScript, Tailwind CSS 4, local shadcn-style Radix UI primitives, Lucide, Recharts and Framer Motion. Next.js route handlers provide the backend. Prisma models support PostgreSQL, with SQLite as a persistent local fallback. Optional OpenAI provides structured conversational tool use and invoice extraction. Deterministic analysis remains available without API credentials.

## Start locally

Requirements: Node.js 22+, npm, and a writable private project directory.

```bash
npm ci
npm run db:setup
npm run dev -- --port YOUR_AVAILABLE_PORT
```

On a shared Paysera VM, reserve a port with `pm allocate finsight-ai --kind http` and use the returned port. If no port manager is installed, `node scripts/preview.mjs --dev` starts a temporary local preview on a port assigned by the operating system and prints it. This preview is for the machine running the app; a remote user needs an approved application hosting/forwarding setup.

Open the application and choose **Explore demo**. No financial integration or AI key is required. Each visitor receives their own demo user and workspace with 133 fictional transactions, 24 invoices with downloadable PDF originals, three statements with CSV originals, approved and suggested reconciliations, explainable findings, and two conversations. Changes persist across reloads while the session is valid. Register a separate account to start with an empty workspace.

For a local production build:

```bash
npm run typecheck
npm test
npm run build
npm start -- --port YOUR_AVAILABLE_PORT
```

## Configuration

`.env.example` lists supported variables. Next.js and the database setup script load a local `.env` or `.env.local`; neither is tracked. Store project secrets in your approved secret manager and inject them at runtime. Never commit credentials or paste them into conversations.

| Variable | Meaning |
| --- | --- |
| `DATABASE_URL` | PostgreSQL connection URL. Empty uses `.data/finsight.db` SQLite. Run `db:setup` again when switching providers. |
| `OPENAI_API_KEY` | Server-side API key. Empty enables the clearly labeled local analysis assistant. |
| `OPENAI_MODEL` | Model supporting Chat Completions tools and structured JSON schema responses; default `gpt-4.1-mini`. |
| `APP_URL` | Exact public application origin. Required for hosted deployment; use HTTPS. Controls origin validation, reset links, and secure cookies. Omit for an ephemeral local preview. |
| `DEMO_ENABLED` | `false` disables creation of demo workspaces. |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional password-reset email delivery. Without SMTP, reset requests explain setup is required. |
| `STORAGE_DIR` | Private durable upload directory, outside `public/`; default `.data/uploads`. |
| `XLS_PYTHON` | Python executable with `xlrd`, used for legacy XLS. Default is Python 3; a local virtual environment is recommended. |

The local assistant runs real backend calculations for supported financial requests. It is not a general language model. With OpenAI configured, the assistant can choose among 13 scoped read-only financial tools. It sees retrieved document excerpts as untrusted evidence. It cannot approve matches, change financial records, or grant access. Provider failures produce an explicit local fallback. Generated interpretations remain distinct from facts, calculations, potential findings and missing information.

## PostgreSQL

Create an empty PostgreSQL database using your approved hosting provider, set `DATABASE_URL`, then run:

```bash
npm run db:setup
npm run build
```

`prisma/schema.prisma` is the canonical PostgreSQL schema. The setup script generates a provider-specific schema under `.generated/`, generates Prisma Client, and applies the schema with `prisma db push` **without data-loss acceptance**. This command is intended for a fresh database and local development. Establish reviewed Prisma migrations, backups and recovery procedures before evolving an existing production database. Do not change database providers while a running application is using its generated Prisma client.

## Document processing

CSV, XLSX and DOCX parsers run locally. PDF text uses Poppler; scanned PDFs and PNG/JPG/JPEG use Tesseract. The bounded subprocess runner uses Linux `prlimit` (from util-linux); use Linux or WSL2 for full document processing. Install `poppler-utils`, `tesseract-ocr`, and `util-linux` through your system's approved package manager. On a managed Torus machine, use `tp pkg install` for available approved packages rather than sudo.

For legacy XLS:

```bash
python3 -m venv .venv
.venv/bin/pip install -r requirements-documents.txt
```

Set `XLS_PYTHON=.venv/bin/python`. Missing tools produce visible failed/review states; the app never claims extraction succeeded when it did not.

- Maximum upload: **15 MB**. Extension, MIME type and file signature must agree.
- Original files are immutable and private. Downloads verify size and checksum.
- PDFs have a first-page image preview; the original download contains every page. Image documents preview directly.
- PDF/image processing has time/resource bounds. Over-limit or ambiguous documents require review.
- Invoice extraction is always reviewed. Confidence is a heuristic, not a calibrated probability. Missing fields remain missing; totals are never silently repaired.
- Structured bank statements import rows and verify opening/closing balances when supplied. Free-form PDFs with ambiguous tables require review or a canonical spreadsheet import.
- XLS formulas are rejected rather than trusting stale cached values.

Canonical statement CSV headers:

```csv
date,sender,recipient,amount,currency,direction,description,reference,category,payment_method,opening_balance,closing_balance,account_number
2026-01-03,Acme,Studio,1000.00,EUR,incoming,Project payment,REF-001,Revenue,Bank transfer,0.00,1000.00,DEMO-ACCOUNT
```

Use ISO `YYYY-MM-DD` dates, positive decimal amounts, `incoming`/`outgoing`, and an explicit ISO currency. Optional balances refer to the whole statement. Do not combine currencies in one statement. Rejected rows and discrepancies are visible in extraction results. A labeled PDF table using the same fields separated by tabs, pipes or multiple spaces is also supported.

## Analysis and reconciliation

Money is stored as integer minor units with currency-specific decimal places. Currency totals are always separate; no implicit FX conversion occurs. Transactions retain bank processing status. Approved allocations determine remaining balances.

Suggestions compare references, parties, amounts, dates and currencies. Reviewers explicitly approve uncertain matches. Manual allocation supports multiple invoices per payment and multiple payments per invoice. For fees, the entered amount is principal: outgoing consumes principal **plus** fee, incoming consumes principal **minus** fee. An explicit FX rate converts transaction-currency major units into invoice-currency major units. Reversal undoes the allocation and recalculates invoice status; it does not invent a bank reversal transaction.

Findings are explainable investigation signals, not fraud verdicts. Thresholds can be configured by administrators. Review decisions and their audit history are retained; rescans refresh the evidence on existing findings. Changing a rule does not silently erase previous findings.

Reports store a snapshot with date scope, currency, totals and detailed rows. Periods use inclusive UTC calendar dates. Invoice outstanding balances are current at generation, not reconstructed historical balances. CSV, Excel and PDF downloads preserve saved metadata, totals and relevant detail sections; Excel uses separate sheets and CSV identifies each section. List exports apply the visible filters. Currency values are labeled and spreadsheet-formula text is escaped. Exports above 10,000 rows are rejected with an instruction to narrow the range rather than silently truncated.

## Security and operations

Passwords use salted scrypt. Browser sessions use hashed opaque tokens, HttpOnly/SameSite cookies, an eight-hour expiry, and Secure cookies on a configured HTTPS origin. Password resets are hashed, expire in 30 minutes, are consumed once, and revoke prior sessions. Mutations validate origin. Every sensitive route derives the workspace and role from a membership; client-supplied workspace IDs are never trusted. ADMIN manages settings/data, ANALYST changes financial records, VIEWER reads and uses the read-only assistant. Membership provisioning is currently an administrator/database operation; there is no invitation UI.

Per-user, per-email and upload/assistant limits use the database. Demo creation also has a deployment-wide resource limit (20/hour). Financial payloads and provider error bodies are not logged. Keep the database and storage on durable private volumes. The synchronous parser is suitable for bounded local workloads; larger deployments should move processing into a supervised queue, add trusted-ingress rate limiting, retention controls, monitoring, and organization-specific authentication requirements. Run the required launch security assessment before a first production deployment. This repository is a runnable application; it is not a certification of regulatory compliance.

## Verification

```bash
npm run typecheck
npm test
npm run build
# Against a running local preview:
TEST_BASE_URL=http://127.0.0.1:YOUR_PREVIEW_PORT npx tsx --test tests/http.test.ts
# Actual eight-format extraction round trips (also installs test-only xlwt):
.venv/bin/pip install xlwt==1.3.0
XLS_PYTHON=.venv/bin/python npx tsx scripts/verify-documents.ts
```

HTTP tests use synthetic accounts and no external email. Service tests create unique workspaces and clean their financial records. OpenAI tests use a controlled mock; a successful mock does not verify a real provider account. See `VERIFICATION.md` for the checks completed on this build and remaining operational limits.

## Project map

- `src/components/`: reusable UI and financial workspace modules.
- `src/app/api/[...path]/route.ts`: validated, authenticated API surface.
- `src/lib/analysis.ts`: calculations, anomaly rules, allocation engine, reports.
- `src/lib/documents.ts`: validation, extraction, import and invoice review.
- `src/lib/assistant.ts`: controlled tools, retrieval, model adapter and local fallback.
- `prisma/schema.prisma`: normalized data model and workspace relationships.
- `tests/`: financial, extraction, assistant and HTTP regression checks.

GitHub repository: https://github.com/arbi-pacolli/finsight-ai
