#!/usr/bin/env bash
# Nightly logical backup of the StorePilot MySQL database.
# Intended for cron on the VPS: 0 2 * * * /opt/storepilot/infrastructure/scripts/backup-mysql.sh
# Hostinger managed MySQL: use Hostinger's own backups or run mysqldump from a host you control.
set -euo pipefail

BACKUP_DIR="${BACKUP_DIR:-/var/backups/storepilot}"
RETENTION_DAYS="${RETENTION_DAYS:-14}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
mkdir -p "$BACKUP_DIR"
chmod 700 "$BACKUP_DIR"

docker compose -f "$(dirname "$0")/../docker-compose.yml" exec -T mysql \
  sh -c 'exec mysqldump --single-transaction --routines --triggers -u"$MYSQL_USER" -p"$MYSQL_PASSWORD" "$MYSQL_DATABASE"' \
  | gzip > "$BACKUP_DIR/storepilot-$STAMP.sql.gz"

find "$BACKUP_DIR" -name 'storepilot-*.sql.gz' -mtime +"$RETENTION_DAYS" -delete
echo "Backup written: $BACKUP_DIR/storepilot-$STAMP.sql.gz"
