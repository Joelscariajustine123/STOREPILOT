# StorePilot

**Every Sale. Every Stock. Every Detail. Under Control.**

StorePilot is a supermarket billing and business-management ecosystem built by
**Veinbit Software Solutions LLP**. It combines an offline-first Windows POS, an
owner mobile app, and a Node.js/PostgreSQL backend that both applications share.

## Components

| Component | Path | Platform | Status |
|---|---|---|---|
| POS application | `apps/storepilot_pos` | Windows desktop | Phase 5 (desktop billing on the local database) |
| Owner application | `apps/storepilot_owner` | Android, iOS | Phase 4 (sign-in gating, dashboard shell) |
| Shared Flutter core | `packages/storepilot_core` | Dart package | Phase 4 (auth, networking, money, theme, shared login) |
| Backend API | `backend` | Node.js 22, TypeScript, Express, Prisma | Phase 12 (auth, RBAC, users, catalogue, inventory, suppliers, purchases, customers, finance, reports, offline sync, invoice OCR, multi-branch, security hardening) |
| Infrastructure | `infrastructure` | Docker Compose, Nginx | Phase 1 |
| Documentation | `docs` | Markdown | Phase 1 |

See [docs/architecture.md](docs/architecture.md) for the system design and
[docs/roadmap.md](docs/roadmap.md) for the phased delivery plan.

## Repository layout

```
apps/
  storepilot_pos/        Windows POS entry point (Flutter)
  storepilot_owner/      Owner mobile entry point (Flutter)
packages/
  storepilot_core/       Shared config, theme tokens, networking primitives
backend/                 Node.js + TypeScript API (versioned under /api/v1)
infrastructure/          Docker Compose, Nginx, operational scripts
docs/                    Architecture, setup, API and deployment guides
.github/workflows/       CI (pull request checks; deployment added in Phase 14)
```

## Quick start

- Backend: see [docs/backend-setup.md](docs/backend-setup.md)
- Flutter applications: see [docs/flutter-setup.md](docs/flutter-setup.md)
- Database: see [docs/database-setup.md](docs/database-setup.md)
- API reference: see [docs/api.md](docs/api.md)
- Production deployment: see [docs/deployment.md](docs/deployment.md)

## Contributing

1. Branch from `main` and open a pull request.
2. All CI checks (backend typecheck/tests/build and Flutter analyze/test) must pass.
3. Never commit `.env` files, credentials, private keys, signing keys, database
   dumps or generated secrets. See `.gitignore`.

## Licence

Proprietary. Copyright © Veinbit Software Solutions LLP. All rights reserved.
