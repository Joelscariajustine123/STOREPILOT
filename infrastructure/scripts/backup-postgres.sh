#!/usr/bin/env bash
# Nightly logical backup of the StorePilot database.
# Intended for cron on the VPS: 0 2 * * * /opt/storepilot/infrastructure/scripts/backup-postgres.sh
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/storepilot}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

docker compose -f "$(dirname "$0")/../docker-compose.yml" exec -T postgres \
  pg_dump -U "${POSTGRES_USER:-storepilot}" -d "${POSTGRES_DB:-storepilot}" --format=custom \
  > "$BACKUP_DIR/storepilot-$STAMP.dump"

find "$BACKUP_DIR" -name 'storepilot-*.dump' -mtime +"$RETENTION_DAYS" -delete
echo "Backup written: $BACKUP_DIR/storepilot-$STAMP.dump"
