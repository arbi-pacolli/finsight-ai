# Verified behavior and deployment limits

Verification performed 2026-12-03. Record timestamps and date filters use UTC.

| Check | Observed result |
| --- | --- |
| TypeScript | `npm run typecheck` passed. |
| Production build | `npm run build` passed; application and authenticated API routes compiled. |
| Service suite | 42 tests passed against PostgreSQL 17; HTTP test skipped in that service-only command and run separately. SQLite service checks also passed. |
| HTTP workflow | Passed against development and production servers: auth, two-workspace isolation, CSV import, exact incoming totals, invalid-file rejection, sourced chat, report generation, CSV/Excel/PDF download, foreign-report rejection, CSRF, rule settings, finding review, audit, logout/login and data deletion. |
| Browser workflow | Passed against production server: isolated demo, 100+ transactions, 20+ invoices, 3 statements, original download, rendered first-page PDF image, all 10 sections, invoice save, sourced chat, export, 1440px desktop and 390px mobile with no page errors or horizontal overflow. PDF preview and assistant screenshots were visually inspected. |
| Actual document extraction | CSV, XLSX, XLS, DOCX, PDF text, scanned PDF, PNG and JPG verified against fixed known amounts. Labeled PDF statement balances verified. Original bytes/checksum, cross-workspace read/edit denial, invoice edit validation and auditing checked. Repeated on PostgreSQL. |
| Financial correctness | Split/partial allocations, explicit FX including JPY precision, incoming/outgoing fees, reversals, concurrent over-allocation rejection, independent currency totals, calendar boundaries and inclusive reports passed. |
| Complete exports | Seven additional SQLite tests passed: saved report metadata/totals/all sections, invoice-only reports, mixed-currency precision, unchanged snapshots after record edits, active table filters, foreign-report rejection and visible row-limit errors. |
| PDF preview | An additional real-PDF test passed: first-page PNG output, fixed pixel bounds, unchanged original bytes, workspace isolation, malformed/non-PDF rejection and temporary-file cleanup. |
| Assistant safety | Tests cover scoped read-only tools, persisted history, prompt-injection text remaining inert, exact calculations, honest provider fallback, rejection of foreign/invented citations and atomic regeneration. A comparison of both directions was verified after reproducing and fixing an outgoing-only filter bug. |
| Dependencies | `npm audit --omit=dev --audit-level=moderate` reported zero vulnerabilities. The complete install audit also reported zero. |
| Independent review | Fixed inconsistent private storage paths, reset-link/UI mismatch, finding status mismatch, regeneration append behavior, shared public auth quota, silent export truncation, incomplete report exports, ignored list filters, duplicate-upload errors and exposed internal storage path. Narrow follow-up review found both export issues addressed. |

The checks compare against known fixture amounts, actual source file bytes, HTTP responses, and the requested user flows. They are not a claim that arbitrary bank statement layouts or all production conditions have been tested.

## Explicit external and operational limits

- Live OpenAI and SMTP were not configured and have not been tested against real accounts. The working local assistant is explicitly identified; SMTP reset requests explain the setup requirement. OpenAI calls were tested with controlled successful and failed mock responses.
- Invoice confidence and matching scores are heuristics. Free-form or ambiguous statement layouts require review or canonical spreadsheet input. OCR can misread values; no automatic correction or approval occurs.
- Reports use current reconciliation balances when generated, rather than a historical accounting ledger replay.
- This build uses bounded synchronous document processing. Production queues, institutional SSO, tenant provisioning/invitations, operational retention, backups and migrations require deployment work appropriate to the target organization.
- No production deployment or regulatory certification was performed. The repository includes a verified local production build and PostgreSQL-compatible services.
- A separate authorized Google Chat test message was delivered through the user's existing connection. This does not constitute a webhook, a bot identity named Torus AI, or an active hourly notification routine.
