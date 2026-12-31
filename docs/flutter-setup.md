# Flutter setup

Requirements: Flutter stable (3.27+), Dart 3.6+. For the POS: Windows 10/11 with
Visual Studio "Desktop development with C++" workload.

```bash
cd packages/storepilot_core && flutter pub get
cd ../../apps/storepilot_pos && flutter pub get
cd ../storepilot_owner && flutter pub get
```

Platform folders are generated per app (they are committed once created):

```bash
cd apps/storepilot_pos   && flutter create --platforms=windows --project-name storepilot_pos .
cd apps/storepilot_owner && flutter create --platforms=android,ios --project-name storepilot_owner .
```

Run against a local backend:

```bash
flutter run -d windows --dart-define=API_BASE_URL=http://localhost:4000
flutter run --dart-define=API_BASE_URL=http://10.0.2.2:4000   # Android emulator
```

Quality gates (same as CI):

```bash
flutter analyze --fatal-infos
flutter test
```

Code generation (Freezed, JSON, Drift) is required before analyze and test in every
package. Generated `*.g.dart` and `*.freezed.dart` files are git-ignored, so run this
after a fresh clone and after changing a model or table:

```bash
dart run build_runner build --delete-conflicting-outputs
```

Run it in `packages/storepilot_core`, `apps/storepilot_pos` and `apps/storepilot_owner`.
CI runs the same step in each matrix job.

## Phase 4 layout

```
packages/storepilot_core/lib/src/
  auth/        Session model, permission keys, AuthRepository, SessionController,
               secure and in-memory session storage, Riverpod providers
  errors/      Typed Failure hierarchy and Result (Ok / Err)
  money/       Money as integer paise, decimal parsing, Indian digit grouping
  network/     ApiClient (Dio), endpoints, error-envelope to Failure mapping
  presentation/ Shared LoginScreen, SplashScreen, AccessDeniedScreen
  theme/       Brand colours and buildStorePilotTheme(Brightness)
apps/storepilot_pos/lib/src/
  data/local/  Drift database (schema v1), tables, DAOs (products, outbox, sales)
  data/repositories/  ProductRepository, SalesRepository (idempotent), SyncQueueRepository
  domain/      OutboxStatus state machine, SaleDraft validation, sync payload mapping
  app/         Routing gated on billing:create, Riverpod providers
apps/storepilot_owner/lib/src/
  app/         Routing gated on reports:read, owner app shell
  features/    Dashboard placeholder
```

Both apps use `package:material_ui/material_ui.dart` instead of
`package:flutter/material.dart`, which the Flutter 3.50 SDK marks as deprecated;
CI runs `flutter analyze --fatal-infos`.

Money is handled as integer paise and quantities as integer thousandths; the API
sends decimal strings, converted at the boundary.

Tokens are stored with `flutter_secure_storage` (Windows Credential Manager,
Android Keystore, iOS Keychain). A cached session restores offline; the access token
is renewed on the first 401 with one shared refresh request. Only an explicit
refresh rejection ends the session; a network error keeps it.

## Offline sales (POS)

`SalesRepository.recordSale` validates the bill, then in one transaction writes the
sale, its lines and payments, deducts local stock and enqueues an outbox entry.
Saving the same client UUID twice returns the first result and creates nothing new.

Outbox states: `pending` to `processing`, then `synced` (terminal), `failed` or
`requiresReview`; `failed` and `requiresReview` may return to `pending`. Every
transition runs in a transaction that checks the expected current state, so two
workers cannot claim the same entry, and writes a sync log entry. Rows are kept
after synchronisation. The network sync engine arrives in Phase 10.

## POS billing (Phase 5)

- `domain/cart.dart` is pure Dart. Prices are GST-inclusive, so GST is extracted
  from each line total. Totals are rounded to the rupee with a round-off line.
- Quantities are in thousandths (1.250 kg = 1250). Line discounts are capped at the
  line value.
- Bill numbers come from `BillCounters`, one row per prefix, incremented inside the
  sale transaction. A failed or rejected checkout consumes no number.
- Checkout is idempotent on the client UUID, and the outbox entry is written in the
  same transaction as the sale.
- Payments: cash, UPI, card or credit, in one or more lines. Card and UPI cannot
  exceed the balance; change can only be given back from cash.
- Terminal identity comes from build-time defines: `BRANCH_ID`, `BILL_PREFIX`,
  `DEVICE_ID` (defaults: `branch-main`, `MAIN`, `pos-local`). Example:
  `flutter run -d windows --dart-define=BILL_PREFIX=KOCHI1`.
- Not in Phase 5: holding bills, returns, receipt printing and server sync (Phase 10).

## Offline sync (Phase 10)

- The till sends its outbox to `POST /sync/push` every 60 seconds (set in `main.dart`) and on demand
  (**Sync now** on the home screen). Only one run happens at a time.
- Each outbox entry moves pending -> processing -> synced, requiresReview, or failed. Failed entries
  return to pending on the next run, up to five attempts.
- Products, barcodes and customers are pulled in pages from a saved cursor (table `SyncStates`,
  schema version 3) and upserted locally.
- Stock adjustments carry the branch they were made in.

Not yet: an owner screen for review items (review is done through the API for now), background sync
when the app is closed, and offline stock for batch-tracked products (adjustments for those go to review
because the till does not record batches).

## Owner application (Phase 9)

- Dashboard, sales by day, and profit and GST screens. All read-only, from `/api/v1/reports/*`.
- Each dashboard card loads on its own. A 403 shows "Not available for your account" instead of an error.
- Periods are "Today" and "This month" (UTC days, matching the API).
- Cost of goods and net profit are estimates, labelled as such in the UI.
- Not yet: push notifications, offline caching of reports, a custom date range, and CSV or PDF export.

## Products and stock (Phase 6)

- The stock screen (`Products and stock`) lists active products with their local quantity.
  Search matches name or SKU. The low-stock filter shows items at or below their reorder level.
- Manual adjustments (opening, adjustment, damage) are checked against local stock, then
  written together with an outbox entry (`stock_adjustment`) in one transaction. Stock
  cannot go negative, and the sync payload uses the API's decimal form (`"-2.000"`).
- Adjustments need `inventory:adjust`. The screen is visible with `inventory:read`.
- Product creation and editing are API-first (see `docs/api.md`). Offline product
  maintenance from the POS is not in this phase.
