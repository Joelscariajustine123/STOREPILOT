# Architecture

## System overview

```
 ┌──────────────────────┐        ┌──────────────────────┐
 │ StorePilot POS       │        │ StorePilot Owner     │
 │ Flutter · Windows    │        │ Flutter · Android/iOS│
 │ Drift (SQLite) local │        │                      │
 └─────────┬────────────┘        └──────────┬───────────┘
           │ REST (Dio) + Socket.IO          │ REST + Socket.IO
           │ offline sync queue              │ push notifications
           └──────────────┬──────────────────┘
                          ▼
              ┌──────────────────────────┐
              │ Nginx (TLS, rate limit)  │  api.veinbit.com
              └────────────┬─────────────┘
                           ▼
              ┌──────────────────────────┐
              │ Node.js API (Express,    │  /api/v1/*
              │ TypeScript, Socket.IO)   │
              └────────────┬─────────────┘
                           ▼
              ┌──────────────────────────┐
              │ PostgreSQL 16 (Prisma)   │  nightly pg_dump backups
              └──────────────────────────┘
```

Both Flutter applications talk to the same backend and the same business database.

## Backend

Modular monolith. Every business module follows the same layout:

```
src/modules/<module>/
  <module>.routes.ts       HTTP routing and OpenAPI annotations
  <module>.controller.ts   Request/response mapping only
  <module>.service.ts      Business rules
  <module>.repository.ts   Persistence (where data access is non-trivial)
  <module>.schemas.ts      Zod validation schemas
```

Cross-cutting code lives in `src/common/` (errors, middleware, logging) and
configuration is validated once at boot in `src/config/env.ts`.

Persistence uses Prisma (`backend/prisma`). The database client is created in `src/database/prisma.ts` and its health check is registered at boot.

Health checks are pluggable: each module registers `HealthCheck` items so the
`/api/v1/health` endpoint reports dependency status without exposing internals.

## Flutter applications

Feature-first Clean Architecture. Each feature is split into:

```
lib/features/<feature>/
  data/           Data sources, DTOs, repository implementations
  domain/         Entities, repository contracts, use cases
  presentation/   Screens, widgets, Riverpod providers
```

Shared code goes into `packages/storepilot_core` so business rules and
design tokens are never duplicated between the POS and Owner apps.
Dependency injection and state use Riverpod; navigation uses GoRouter with
role-specific route tables per application entry point.

## Offline-first synchronisation (Phase 10)

- The POS writes every transaction to local Drift/SQLite first.
- Each transaction carries a client-generated UUID used as an idempotency key.
- A pending-sync queue tracks statuses: `pending`, `processing`, `synced`,
  `failed`, `requires_review`.
- Local records are never deleted until the server confirms the sync.
- The server treats repeated UUIDs as duplicates and returns the original result.

## Data isolation

All business records carry `business_id`; branch-scoped records also carry
`branch_id`. Authorisation middleware enforces both for every request.

## Security baseline

- Passwords hashed with a modern adaptive algorithm (argon2id or bcrypt).
- Short-lived JWT access tokens (HS256); opaque refresh tokens stored as SHA-256 hashes, rotated on use, with reuse detection that revokes the session chain.
- Permissions resolved from the database per request; deactivation takes effect immediately.
- Account lockout after repeated failures; generic login errors and timing equalisation.
- Role assignment cannot grant permissions the caller does not hold.
- Helmet headers, CORS allow-list, request rate limiting, 1 MB JSON body limit.
- Zod validation on all inputs; Prisma parameterised queries (no raw SQL concatenation).
- Secrets only via environment variables or GitHub Secrets.

### Phase 4 notes

- `storepilot_core` holds everything both apps share: configuration, the typed
  failure model, the Dio client with single-flight token refresh, secure session
  storage, the auth repository and controller, `Money`, the theme and the shared
  login and access-denied screens.
- Each application wires its own router. The POS requires `billing:create`, the
  owner dashboard requires `reports:read`. These checks only shape the UI; the
  backend re-checks every request.
- The POS database is Drift (SQLite). Money is stored as paise and GST as basis
  points. The outbox table is the single source of truth for what still has to
  reach the server.
