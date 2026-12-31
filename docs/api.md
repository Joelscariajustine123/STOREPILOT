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

Planned modules: businesses, branches, products, inventory, billing,
purchases, suppliers, customers, payments, expenses, reports, notifications,
synchronisation.
