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
| `npm test` | Vitest unit and API tests |
| `npm run build` | Compile to `dist/` |
| `npm start` | Run the compiled server |

Configuration is validated at start-up. In `NODE_ENV=production` the process
refuses to boot unless `DATABASE_URL`, `JWT_ACCESS_SECRET` and
`JWT_REFRESH_SECRET` are set. Generate secrets with `openssl rand -base64 48`.

Docker image: `docker build -t storepilot-backend backend/`
