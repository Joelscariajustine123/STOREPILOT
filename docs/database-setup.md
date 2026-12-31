# Database setup

PostgreSQL 16. Prisma ORM is introduced in Phase 2; this document will be
extended with the schema and migration workflow then.

## Local instance with Docker

```bash
cp infrastructure/.env.example infrastructure/.env   # set POSTGRES_PASSWORD
docker compose -f infrastructure/docker-compose.yml up -d postgres
```

PostgreSQL is bound to `127.0.0.1:5432` only. Set `DATABASE_URL` in
`backend/.env` accordingly:

```
DATABASE_URL=postgresql://storepilot:<password>@localhost:5432/storepilot?schema=public
```

## Backups

`infrastructure/scripts/backup-postgres.sh` writes compressed `pg_dump`
archives to `/var/backups/storepilot` and keeps 14 days by default. Schedule it
with cron on the VPS and copy archives off-server periodically. Restore with
`pg_restore` after validating on a scratch database.
