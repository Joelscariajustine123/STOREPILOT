# Security

This document lists what the StorePilot backend and apps protect against, where each control is
tested, and what is still open. It is a set of automated checks and a review of the code. It is not
a penetration test.

## Controls and where they are tested

| Area | Control | Test |
|---|---|---|
| Authentication | Every API route except health, login, refresh and logout refuses an anonymous caller (401). The route list is read from the router, so a new route is covered automatically | `security.integration.test.ts` (authentication coverage) |
| Tokens | Access tokens are HS256 JWTs (issuer and audience checked). A forged `alg: none` token or a token with a changed signature is refused | `security.integration.test.ts`, `access-token.test.ts` |
| Sessions | Refresh tokens are opaque, stored hashed, single-use, and reuse revokes the family. Five failed logins lock the account for 15 minutes; per-IP rate limits apply | `auth.integration.test.ts` |
| Tenant isolation | Ids from another business return 404, and a branch account cannot read or send stock for another branch | `security.integration.test.ts` (tenant isolation), `transfers.integration.test.ts` |
| Role boundaries | Cashiers cannot reach reports, users, stock adjustments, branches or purchases. Branch accounts cannot see business-wide receivables or payables. Managers cannot create users or branches | `security.integration.test.ts` (role boundaries) |
| Input | Invalid JSON gets 400. Bodies over 1 MB get 413 (invoice images allow 8 MB). SQL-looking text is treated as data. Non-UUID ids return 404 (previously a 500, fixed in Phase 13) | `security.integration.test.ts` (malformed input) |
| Responses | No stack traces, no password or token hashes. Security headers present. `X-Powered-By` removed | `security.integration.test.ts` (response hardening) |
| Secrets | JWT secret must be at least 32 characters. Production refuses to start without a database URL. Deployment credentials live in GitHub Secrets, never in the repository | `guard.test.ts`, `database.integration.test.ts` |
| Money and stock | Stock cannot go negative. Payments cannot exceed the due amount. Idempotency keys stop repeated pushes and transfers from applying twice | `inventory`, `purchasing`, `sync`, `transfers` suites |

## Fixed in Phase 13

- **Invalid ids caused 500 errors.** A path id that is not a UUID made Prisma throw, and the caller got
  an internal error. Those errors now map to 404 with no database detail.

## Open items

These need a decision or a change outside this phase.

1. **Prisma advisories (4 high, from `npm audit`).** The findings are in the Prisma CLI chain: `prisma`,
   `@prisma/config`, `effect` (ReDoS in template-literal schemas) and `deepmerge-ts`. The CLI is installed
   in production because `@prisma/client` declares it as a peer, so it stays in the image. `npm audit`
   proposes Prisma 8.0.1, a major version. The registry has patched `effect` and `deepmerge-ts` only in
   new major versions. Pinning them with an override was not tried: they are not known to work with the
   Prisma config package, and a broken migration tool is worse than the advisory. **Decision needed:**
   upgrade Prisma to 8.x on a separate branch with full test runs, or accept the risk for now.
2. **Local POS database is not encrypted.** The till's SQLite file holds bills, customer names, phone
   numbers and credit balances. Protecting it needs SQLCipher or a key held by Windows (DPAPI). **Decision
   needed.**
3. **Flutter default API address is `http://localhost:4000`.** That is for development. Release builds
   must pass `--dart-define=API_BASE_URL=https://...`. Check this on every release.
4. **Rate limits and lockout counters are in memory.** They are correct for one API instance. Multiple
   instances would need a shared store.
5. **Not verified:** the Docker image build (the daemon was unavailable), the GitHub Actions run, and the
   production server configuration.

## Release checklist (security)

- [ ] `npm audit --omit=dev` reviewed; the Prisma item above is resolved or accepted in writing
- [ ] `JWT_ACCESS_SECRET` is at least 32 random characters, set only in the server environment
- [ ] `NODE_ENV=production`; `ENABLE_API_DOCS` not `true` unless the docs are meant to be public
- [ ] `CORS_ORIGINS` lists only the real front-end origins
- [ ] Flutter release builds use an `https://` API address
- [ ] Database credentials, SSH keys and `.env` files are not in the repository or the image
