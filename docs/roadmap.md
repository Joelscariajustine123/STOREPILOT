# Delivery roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Repository and project architecture | Done |
| 2 | PostgreSQL schema (Prisma) and Node.js backend core | Done (schema, migrations, RBAC seed, database health, integration tests) |
| 3 | Authentication and role permissions | Done (login, rotating refresh tokens, lockout, RBAC, user administration) |
| 4 | Flutter shared architecture and local database (Drift) | Done (core: failures, Dio client with single-flight refresh, secure session, auth repository, Money, theme, shared login; POS: Drift schema v1, outbox state machine, sales and product repositories, gated routing; Owner: gated routing and sign-in flow; 55 Flutter tests) |
| 5 | Desktop POS billing | Done (cart with GST-inclusive pricing and round-off, barcode and search, line discounts, split payments, gap-free bill numbers, offline checkout; 42 POS tests) |
| 6 | Product and inventory management | Done (backend: categories, brands, products with barcodes and price history, stock per branch with locked adjustments, batches and expiry, reorder levels, movement ledger; POS: stock screen with low-stock filter and offline adjustments queued for sync; backend 61 integration and 41 unit tests, POS 52 tests) |
| 7 | Purchase, supplier and customer modules | Done (suppliers with payable balance and payments; purchase invoices with exclusive GST, receiving that posts batch-aware stock and payables in one locked transaction; customers with a credit ledger, collections capped at the outstanding balance and credit limits; backend 85 integration and 46 unit tests) |
| 8 | Financial management and reports | Done (cash registers with expected-cash reconciliation; expenses; sales by day; GST summary by rate; profit and loss with estimated cost of goods; stock valuation; receivables and payables; backend 102 integration and 46 unit tests) |
| 9 | Owner mobile application | Done (dashboard with sales, estimated profit, stock value, receivables and payables; sales by day; profit, expenses and GST summary; each card loads independently and shows a note when the account cannot read it; owner app 12 tests) |
| 10 | Offline synchronisation | Done (idempotent push of sales and stock changes with per-entry outcomes; server-side review queue with retry and dismiss; cursor pulls of products and customers; till outbox with automatic retry up to five attempts and a periodic sync; backend 116 integration and 46 unit tests; POS 60 tests) |
| 11 | OCR and premium features | Partly done: invoice OCR endpoint (Tesseract, suggestions only, nothing saved); owner-app premium features not started |
| 12 | Multi-branch support | Done (branch management API for owners; closing a branch blocks new activity there; stock transfers between branches posted as two linked legs in one transaction, with batch-aware FIFO and deadlock-safe locking; backend 140 integration and 57 unit tests) |
| 13 | Testing and security hardening | Done (security suite of 17 tests: every route checked for authentication, tenant isolation, role boundaries, hostile input, response headers; invalid-id 500s fixed; Prisma advisory and local-database encryption left as decisions, see docs/security.md) |
| 14 | GitHub Actions deployment and Hostinger VPS rollout | Planned |
