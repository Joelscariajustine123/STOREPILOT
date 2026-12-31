# Deployment (Hostinger VPS)

Target: Ubuntu LTS VPS, Docker Compose, Nginx reverse proxy, Let's Encrypt TLS,
API at `api.veinbit.com`. Automated CI/CD is added in Phase 14; this page is the
manual baseline it will automate.

## One-time server preparation

1. Create a non-root deploy user with SSH key authentication; disable password login.
2. Enable the firewall: allow OpenSSH and Nginx Full; deny everything else.
   ```bash
   sudo ufw allow OpenSSH && sudo ufw allow 'Nginx Full' && sudo ufw enable
   ```
3. Install Docker Engine with the Compose plugin, and Nginx and certbot.
4. Point the DNS `A` record for `api.veinbit.com` at the VPS.
5. Copy `infrastructure/nginx/storepilot-api.conf` to `/etc/nginx/sites-available/`,
   enable it, obtain the certificate with `certbot --nginx -d api.veinbit.com`,
   then reload Nginx.
6. Place `backend/.env` and `infrastructure/.env` on the server (not in Git).
   `JWT_ACCESS_SECRET` must be a fresh random value on the server only.
7. Create the first tenant (business, main branch and owner) once, with values passed
   as environment variables so the password stays out of shell history:
   ```bash
   docker compose -f infrastructure/docker-compose.yml run --rm \
     -e BUSINESS_CODE=fresh-mart -e BUSINESS_NAME="Fresh Mart" \
     -e OWNER_EMAIL=owner@example.com -e OWNER_NAME="Owner" \
     -e OWNER_PASSWORD="$OWNER_PASSWORD" migrate npm run db:bootstrap
   ```
   Seed the system roles first with `npm run db:seed` (same pattern, `migrate` image).

## Server environment values

Set these in `backend/.env` on the VPS. Replace every `<...>` value; never commit the file.

```bash
NODE_ENV=production
PORT=4000
LOG_LEVEL=info
# Inside Docker Compose the database host is the service name `postgres`, not localhost.
DATABASE_URL=postgresql://storepilot:<POSTGRES_PASSWORD>@postgres:5432/storepilot?schema=public
JWT_ACCESS_SECRET=<at least 32 random characters, generated on the server>
CORS_ORIGINS=<the web origins allowed to call the API, comma-separated>
ENABLE_API_DOCS=false
```

`infrastructure/.env` holds `POSTGRES_PASSWORD` (same value as above) and `POSTGRES_DB`/`POSTGRES_USER`
if they differ from the defaults. Generate the JWT secret with `openssl rand -base64 48`.

## Release steps

```bash
cd /opt/storepilot
git pull --ff-only
docker compose -f infrastructure/docker-compose.yml build backend
docker compose -f infrastructure/docker-compose.yml up -d
curl -fsS https://api.veinbit.com/api/v1/health
```

## Invoice OCR (Tesseract)

The API image installs `tesseract-ocr` and the English language data (see `backend/Dockerfile`).
The OCR test runs in CI after installing Tesseract on the runner; if Tesseract is missing it is
skipped, not failed. The Alpine package names have not been checked by a real image build yet
(the Docker daemon was unavailable in the build environment), so verify with
`docker run --rm <image> tesseract --version` after the first build.

## Operations

- Logs: `docker compose -f infrastructure/docker-compose.yml logs -f backend`
- Backups: schedule `infrastructure/scripts/backup-postgres.sh` via cron.
- Never expose PostgreSQL (port 5432) or the API container port (4000) publicly.
