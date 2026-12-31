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

## Implemented endpoints

| Method | Path | Description |
|---|---|---|
| GET | `/api/v1/health` | Application health and dependency status (200 ok, 503 degraded) |
| GET | `/api/v1/openapi.json` | OpenAPI 3.1 document (non-production by default) |
| GET | `/api/docs` | Swagger UI (non-production by default) |

Planned modules (Swagger UI will be served once business modules land):
authentication, users, businesses, branches, products, inventory, billing,
purchases, suppliers, customers, payments, expenses, reports, notifications,
synchronisation.
