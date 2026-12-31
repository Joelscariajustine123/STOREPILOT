# API reference

Base URL: `https://api.veinbit.com/api/v1` (production) or `http://localhost:4000/api/v1` (local).

All business endpoints are versioned under `/api/v1/`. Responses are JSON.

## Conventions

- Errors use one shape:
  ```json
  { "error": { "code": "VALIDATION_ERROR", "message": "Request validation failed", "details": [] } }
  ```
- Validation failures return `400`, authentication `401`, authorisation `403`,
  missing resources `404`, conflicts `409`, rate limits `429`, unexpected faults `500`.
- Every response includes `X-Request-Id`; send your own (8–64 chars of letters, digits, `-`, `_`) to correlate logs.
- Rate limiting: `RATE_LIMIT_MAX` requests per `RATE_LIMIT_WINDOW_MS` per client.

## Authentication

Sign in with the business code, e-mail and password. Send the access token as
`Authorization: Bearer <token>`. Access tokens last 15 minutes by default; refresh
tokens are single-use and rotate on every refresh.

```bash
curl -X POST /api/v1/auth/login -H 'content-type: application/json' \
  -d '{"businessCode":"fresh-mart","email":"owner@example.com","password":"..."}'
```

Reusing an already-rotated refresh token revokes every session in that chain.
Changing the password signs out all other sessions. Failed sign-ins lock the
account for `LOCKOUT_MINUTES` after `MAX_FAILED_LOGINS` failures (HTTP 423).
Deactivated users are rejected immediately, even with an unexpired access token.

## Permissions

Each user has one role; roles carry permissions such as `billing:create` or
`user:manage`. Permissions are read from the database on every request. The full
catalogue is in `backend/src/database/seed-catalog.ts`.

| Role | Summary |
|---|---|
| SUPER_ADMIN | All permissions; only role allowed to create or change Super Admins |
| OWNER | All permissions |
| MANAGER | Operations, billing, purchasing, reports (no user management) |
| CASHIER | Billing, product and stock lookup, cash register |
| ACCOUNTANT | Reports, audit log, expenses, supplier and customer records |

## Implemented endpoints

| Method | Path | Permission | Description |
|---|---|---|---|
| GET | `/api/v1/health` | none | Application health and dependency status (200 ok, 503 degraded) |
| POST | `/api/v1/auth/login` | none | Sign in; returns access and refresh tokens |
| POST | `/api/v1/auth/refresh` | none | Rotate a refresh token |
| POST | `/api/v1/auth/logout` | none | Revoke the session of a refresh token (204) |
| GET | `/api/v1/auth/me` | authenticated | Current user and permissions |
| POST | `/api/v1/auth/change-password` | authenticated | Change password; signs out other sessions |
| GET | `/api/v1/users` | `user:manage` | List users (`page`, `pageSize`, `q`) |
| POST | `/api/v1/users` | `user:manage` | Create a user (201) |
| PATCH | `/api/v1/users/{id}` | `user:manage` | Change name, role, branch, activation or unlock |
| GET | `/api/v1/roles` | `user:manage` | Roles with their permissions |
| GET | `/api/v1/openapi.json` | OpenAPI 3.1 document (non-production by default) |
| GET | `/api/docs` | Swagger UI (non-production by default) |
| GET | `/api/v1/categories` | `product:read` | Flat list of categories with parent references |
| POST | `/api/v1/categories` | `product:write` | Create a category, optionally under a parent (201) |
| PATCH | `/api/v1/categories/{id}` | `product:write` | Rename or move; cycles and self-parenting are refused |
| GET | `/api/v1/brands` | `product:read` | List brands |
| POST | `/api/v1/brands` | `product:write` | Create a brand (201); duplicate names return 409 |
| GET | `/api/v1/products` | `product:read` | Search and list (`q` matches name, SKU or barcode; `categoryId`, `brandId`, `active`, `page`, `pageSize`) |
| POST | `/api/v1/products` | `product:write` | Create with barcodes and opening price (201); selling price may not exceed MRP |
| GET | `/api/v1/products/by-barcode/{code}` | `product:read` | Resolve a scanned barcode; 404 if unknown |
| GET | `/api/v1/products/{id}` | `product:read` | One product |
| PATCH | `/api/v1/products/{id}` | `product:write` | Update; MRP or selling-price changes add a price history row; barcodes replace the set |
| GET | `/api/v1/inventory/stock` | `inventory:read` | Stock per branch (`branchId`, `q`, `lowStockOnly`, paging). Unrestricted users must pass `branchId` |
| POST | `/api/v1/inventory/adjustments` | `inventory:adjust` | Opening stock, adjustment or damage (201). Signed decimal `quantityDelta`; stock never goes negative; batch-tracked products need `batchNumber` |
| PUT | `/api/v1/inventory/reorder-level` | `inventory:adjust` | Set the reorder level for a product in a branch |
| GET | `/api/v1/inventory/movements` | `inventory:read` | Movement ledger, newest first (`branchId`, `productId`, paging) |
| GET | `/api/v1/inventory/batches/expiring` | `inventory:read` | Batches with stock expiring within `days` (default 30), soonest first |
| GET | `/api/v1/suppliers` | `supplier:write` | Paged suppliers with the amount payable to each |
| POST | `/api/v1/suppliers` | `supplier:write` | Create a supplier with optional opening balance (201) |
| GET | `/api/v1/suppliers/{id}` | `supplier:write` | One supplier with payable balance |
| PATCH | `/api/v1/suppliers/{id}` | `supplier:write` | Update details or activation |
| POST | `/api/v1/suppliers/{id}/payments` | `supplier:write` | Pay against a received invoice (`purchaseId`) or on account (201) |
| GET | `/api/v1/purchases` | `purchase:write` | Paged invoices (`branchId`, `supplierId`, `status`, `from`, `to`); branch accounts see their branch only |
| POST | `/api/v1/purchases` | `purchase:write` | Record an invoice as an order (201). Optional `clientUuid` makes retries safe |
| GET | `/api/v1/purchases/{id}` | `purchase:write` | One invoice with its lines |
| POST | `/api/v1/purchases/{id}/receive` | `purchase:write` | Receive goods: posts stock (batch-aware) and makes the invoice payable. Only from ORDERED |
| POST | `/api/v1/purchases/{id}/cancel` | `purchase:write` | Cancel an order that has not been received |
| GET | `/api/v1/customers` | `customer:write` | Paged customers with outstanding balance |
| POST | `/api/v1/customers` | `customer:write` | Create with credit limit (201); duplicate phone returns 409 |
| GET | `/api/v1/customers/{id}` | `customer:write` | One customer with outstanding balance |
| PATCH | `/api/v1/customers/{id}` | `customer:write` | Update details, credit limit or activation |
| POST | `/api/v1/customers/{id}/collections` | `customer:write` | Record money received (201). Cannot exceed the outstanding balance |
| GET | `/api/v1/customers/{id}/ledger` | `customer:write` | Credit ledger, newest first |
| POST | `/api/v1/cash-registers/open` | `cash:manage` | Open a register for the signed-in cashier (201); one open register per cashier |
| POST | `/api/v1/cash-registers/{id}/close` | `cash:manage` | Close with counted cash; returns expected cash and difference. Only the opener, or an unscoped account |
| GET | `/api/v1/cash-registers` | `cash:manage` | Paged registers (`branchId`, `status`) |
| POST | `/api/v1/expenses` | `expense:write` | Record an expense (201). Branch accounts are forced to their branch. No delete: correct with a reversing entry |
| GET | `/api/v1/expenses` | `expense:write` | Paged expenses with period total (`from`, `to`, `category`, `branchId`) |
| GET | `/api/v1/reports/sales` | `reports:read` | Completed sales per UTC day, with refunds netted (`from`, `to` required; max 366 days) |
| GET | `/api/v1/reports/gst` | `reports:read` | Output tax on sales and input tax on received purchases, by GST rate |
| GET | `/api/v1/reports/profit-loss` | `reports:read` | Net sales, estimated cost of goods, expenses and net profit |
| GET | `/api/v1/reports/stock-valuation` | `reports:read` | Stock on hand at purchase price, now |
| GET | `/api/v1/reports/receivables` | `reports:read` | Customer balances owed. Unscoped accounts only |
| GET | `/api/v1/reports/payables` | `reports:read` | Supplier balances owed. Unscoped accounts only |
| POST | `/api/v1/sync/push` | per entry: `billing:create` (sale) or `inventory:adjust` (stock) | Send queued changes from a till. Each entry is keyed by its client UUID and applied at most once. Returns one outcome per entry |
| GET | `/api/v1/sync/products` | `product:read` | Products changed since a cursor, with barcodes, MRP and selling price (`cursor`, `limit`) |
| GET | `/api/v1/sync/customers` | `billing:create` | Customers changed since a cursor, with credit limit and outstanding balance |
| GET | `/api/v1/sync/records` | `sync:manage` | Sync records, filtered by status (`status`, paging) |
| POST | `/api/v1/sync/records/{id}/retry` | `sync:manage` | Re-apply a record that needed review (409 unless it is awaiting review) |
| POST | `/api/v1/sync/records/{id}/dismiss` | `sync:manage` | Stop a record that needed review from being applied; requires a reason |

| POST | `/api/v1/ocr/purchase-invoice` | `purchase:write` | Reads a supplier invoice photo (raw body, `image/png` or `image/jpeg`, max 8 MB) and returns the recognised text with suggested invoice number, date and total. Saves nothing. 503 `OCR_UNAVAILABLE` if Tesseract is not installed |

### Branches and stock transfers

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/api/v1/branches` | signed in | Branches of the business (a branch account sees only its own) |
| GET | `/api/v1/branches/{id}` | signed in | One branch |
| POST | `/api/v1/branches` | `branch:manage` (owners) | Open a branch. `code` is unique per business |
| PATCH | `/api/v1/branches/{id}` | `branch:manage` (owners) | Change name, address, phone, or set `status` to `ACTIVE` or `INACTIVE` |
| POST | `/api/v1/stock-transfers` | `inventory:adjust` | Send stock from one branch to another. Both legs post in one step. Idempotent on `clientUuid` |
| GET | `/api/v1/stock-transfers` | `inventory:adjust` | Transfers, filtered by `branchId` (matches sending or receiving branch) |

Transfer rules: a branch account may only send out of its own branch; both branches must be `ACTIVE`
(409 `BRANCH_INACTIVE` otherwise); a quantity above the stock held is refused with 409 `INSUFFICIENT_STOCK`
and nothing moves. Batch-tracked products leave the earliest-expiring batches first and arrive with the
same batch number and expiry.

A closed branch refuses new stock, sales, purchases, cash and expense writes with 409 `BRANCH_INACTIVE`.
Reads of its stock and history still work.

### OCR suggestions

The suggestion is a starting point. Each field is `null` when the text does not make it clear, and
`warnings` lists what was missing. The total prefers "Grand total", then "Amount payable", "Net amount",
"Total amount" and "Total"; lines about subtotal, tax, GST and discount are never used as the total.
Dates are read as day-first (`14/03/2026`) and impossible dates are rejected. PDFs are not accepted yet.

### Sync outcomes

| Status | Meaning | What the till does |
|---|---|---|
| `SYNCED` | Applied, or already applied | Marks the entry synced |
| `REQUIRES_REVIEW` | A business rule refused it: stock short, credit over limit, totals inconsistent, bad payload | Marks it for review; the owner retries or dismisses |
| `FAILED` | Not permitted for this account, or branch not allowed | Marks failed; not retried beyond the attempt limit |
| `PENDING` | Transient server error | Marks failed; sent again on the next run |

Sales are applied with their own offline timestamp. Batch-tracked products take stock from the
earliest-expiring batch first, and a sale line that spans batches is split into one row per batch.
A credit payment needs a customer and is refused if it would exceed the credit limit.
Payments must add up to the grand total, and line taxes must add up to the tax total.

Report notes:
- Days are UTC. The business time zone is not stored yet.
- Cost of goods in profit and loss is an estimate: quantity sold x current purchase price.
- Sales reach the server through sync (Phase 10). Sales figures are complete only after that data syncs.
- Refunds are treated as cash when reconciling a register; the return record has no payment method.
- The GST summary does not yet deduct sales returns from output tax.

Purchase GST is added on top of the discounted value (exclusive pricing). Each line is rounded to
paise, half up. Invoice totals are sums of rounded lines.

Ordered or cancelled purchases do not add to the supplier payable. Stock and payable change only on receive.
Receiving a received purchase is refused, and a received purchase cannot be cancelled. Reversing a
receipt needs a purchase-return flow, which is not in this phase.

Supplier and customer endpoints do not have their own read permission yet; reads need the write permission.
Credit sales that increase a customer balance are posted by billing when sync lands (Phase 10).
The credit limit is stored now and enforced at that point.

### Money and quantities on the wire

Money and GST are decimal strings with two places (`"40.00"`, `"18.00"`). Quantities are
decimal strings with three places (`"2.500"`). JSON numbers are accepted on input and converted
to strings before any arithmetic, so no floating-point rounding happens in the API.

### Errors specific to stock

| Code | HTTP | Meaning |
|---|---|---|
| `INSUFFICIENT_STOCK` | 409 | The adjustment would make branch stock negative |
| `INSUFFICIENT_BATCH_STOCK` | 409 | The adjustment would make a batch negative |
| `VALIDATION_ERROR` | 400 | Field-level details, e.g. `sellingPrice` above MRP |

Planned modules: businesses, branches, products, inventory, billing,
purchases, suppliers, customers, payments, expenses, reports, notifications,
synchronisation.
