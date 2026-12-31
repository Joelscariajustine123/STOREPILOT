# Backend setup

Requirements: Node.js 22 LTS, npm 10+, Docker (optional, for PostgreSQL).

```bash
cd backend
cp .env.example .env          # then edit values; never commit .env
npm ci
npm run dev                   # http://localhost:4000 (hot reload)
```

Scripts:

| Command | Purpose |
|---|---|
| `npm run dev` | Development server with hot reload |
| `npm run typecheck` | TypeScript strict type check, no output |
| `npm test` | Vitest unit and API tests (no database needed) |
| `npm run test:integration` | Migrates `TEST_DATABASE_URL` and runs database integration tests |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled server |

Configuration is validated at start-up. In `NODE_ENV=production` the process
refuses to boot unless `DATABASE_URL` is set. Whenever `DATABASE_URL` is set,
`JWT_ACCESS_SECRET` (at least 32 characters) is also required. Generate it with
`openssl rand -base64 48`.

Database commands (`db:migrate`, `db:deploy`, `db:seed`, `db:studio`) are listed in [database-setup.md](database-setup.md).

Swagger UI: http://localhost:4000/api/docs (on by default outside production; set `ENABLE_API_DOCS` to override).

Docker image: `docker build -t storepilot-backend backend/`
