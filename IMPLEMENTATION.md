# FinSight AI implementation plan

## Architecture and constraints
Next.js App Router + TypeScript provides UI and authenticated API routes. Prisma models normalize users, memberships, financial records, documents, conversations and audit events. PostgreSQL is the production database; local SQLite is a persistent, credential-free demo fallback using the same Prisma models. Financial amounts are integer minor units and are never aggregated across currencies. Private originals stay outside public/. Sessions use random opaque tokens stored as hashes; every API operation derives workspace access from the session. Demo sessions receive isolated fictional workspaces. No model or document can grant authorization. Only read-only financial tools are available to the assistant; approvals are explicit UI actions.

## Stages and verification
1. Foundation: dependencies, schema, shared contracts, responsive shell. Type-check and render.
2. Identity: registration/login/logout/reset integration, workspace membership, isolated demo seeding. HTTP isolation checks.
3. Dashboard and transactions: calculated currency-aware metrics, search/filter/sort/pagination/detail/export. Fixture calculations.
4. Document and invoice extraction: signature/size checks, private originals, PDF/DOCX/CSV/Excel/image extraction, confidence and editable review. Import fixtures.
5. Bank statements: normalized records, opening/closing balance verification and import summaries. Fixture balances.
6. Reconciliation: evidence-based candidates, explicit approval, allocations for splits and partial payments, reversals/fees/FX recorded explicitly. Allocation and currency tests.
7. Findings: explainable configurable rules, review states, audit log. Deterministic fixtures.
8. Assistant: persisted conversations, controlled OpenAI tools, document retrieval/citations, honest deterministic fallback. Tool and source tests.
9. Reports/library/settings: stored reports, downloads, exports and configuration. End-to-end workflow.
10. Security and final integration: authorization, upload abuse, production build, desktop/mobile browser checks, documentation and Git handover.

External services are never claimed operational without verification. Unconfigured OpenAI uses a labeled local analysis assistant; missing email setup is explained. Review extracted values rather than silently correcting them. Anomalies are investigation priorities, never fraud determinations.

## Progress
- Repository inspected: empty directory; no framework or Git remote existed.
- Plan established before implementation.
- Stages 1–3: responsive interface, authenticated isolated workspaces, database-derived overview and transaction explorer implemented.
- Stages 4–5: all eight file formats verified with original-file integrity, invoice review, balance checks and explicit ambiguous-document states.
- Stages 6–7: reconciliation approvals/reversals, split/partial/fee/FX allocation, explainable configurable findings and audited decisions implemented and tested.
- Stage 8: tool-based OpenAI adapter, retrieved document chunks, citations, history/regeneration and deterministic local assistant implemented. Live OpenAI needs credentials; mocked integration verified.
- Stages 9–10: document library, settings, stored reports, CSV/XLSX/PDF exports and security checks implemented. Browser workflows and production build passed. PostgreSQL and SQLite service checks passed. See VERIFICATION.md for exact evidence.
