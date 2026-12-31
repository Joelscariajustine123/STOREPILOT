# Database setup

PostgreSQL 16 with Prisma ORM. The schema lives in `backend/prisma/schema.prisma`
and migrations in `backend/prisma/migrations/`.

## Local instance with Docker

```bash
cp infrastructure/.env.example infrastructure/.env   # set POSTGRES_PASSWORD
docker compose -f infrastructure/docker-compose.yml up -d postgres
```

PostgreSQL is bound to `127.0.0.1:5432` only. Set `DATABASE_URL` in `backend/.env`:

```
DATABASE_URL=postgresql://storepilot:<password>@localhost:5432/storepilot?schema=public
```

## Migrations

| Task | Command (from `backend/`) |
|---|---|
| Create and apply a new migration (development) | `npm run db:migrate -- --name <description>` |
| Apply committed migrations (CI, staging, production) | `npm run db:deploy` |
| Regenerate the Prisma client after schema edits | `npm run db:generate` |
| Load system roles and permissions (idempotent) | `npm run db:seed` |
| Create a tenant: business, main branch and owner | `npm run db:bootstrap` (values via environment variables; see script header) |
| Browse data | `npm run db:studio` |

Never edit an applied migration. Make schema changes with `db:migrate`, review the
generated SQL, and commit it with the schema change.

In production, migrations run as a one-off job before the new API starts:

```bash
docker compose -f infrastructure/docker-compose.yml run --rm migrate
```

## Schema overview

| Area | Models |
|---|---|
| Tenancy and access | `Business`, `Branch`, `Role`, `Permission`, `RolePermission`, `User`, `RefreshToken` |
| Catalogue | `Category`, `Brand`, `Product`, `Barcode`, `ProductPrice` |
| Inventory | `Inventory`, `Batch`, `StockMovement` |
| Suppliers and purchasing | `Supplier`, `Purchase`, `PurchaseItem`, `SupplierPayment` |
| Customers | `Customer`, `CustomerLedger` |
| Sales | `CashRegister`, `Sale`, `SaleItem`, `Payment`, `SalesReturn`, `SalesReturnItem` |
| Finance | `Expense` |
| Platform | `Notification`, `AuditLog`, `SyncRecord` |

Conventions:

- UUID primary keys. Money is `Decimal(12,2)`; stock quantities are `Decimal(12,3)`.
- Every business record carries `businessId`; branch-scoped records also carry `branchId`.
- Client-created transactions (`Sale`, `Purchase`, `SalesReturn`, `SyncRecord`) carry a
  `clientUuid` with a unique index. A repeated upload is rejected by the database, so
  the API can return the original result (idempotency).
- Passwords and refresh tokens are never stored in plain text: `User.passwordHash`,
  and `RefreshToken.tokenHash` (SHA-256 of the opaque token).
- Email addresses are unique per business, not globally. Barcodes are unique per business.

## Integration tests

Integration tests run against a real PostgreSQL database. They refuse to run unless
the database name contains `test`, because they truncate every table.

```bash
docker compose -f infrastructure/docker-compose.yml exec postgres \
  psql -U storepilot -d storepilot -c "CREATE DATABASE storepilot_test;"
cd backend
export TEST_DATABASE_URL=postgresql://storepilot:<password>@localhost:5432/storepilot_test?schema=public
npm run test:integration
```

## Backups

`infrastructure/scripts/backup-postgres.sh` writes compressed `pg_dump` archives to
`/var/backups/storepilot` and keeps 14 days by default. Schedule it with cron on the
VPS and copy archives off-server. Restore with `pg_restore` into a scratch database
first to verify.
