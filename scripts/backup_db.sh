#!/usr/bin/env bash
set -euo pipefail
umask 077

APP_DIR="$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/.." && pwd)"
BACKUP_DIR="${MATRIX_BACKUP_DIR:-$APP_DIR/backups}"
DATABASE_NAME="${PGDATABASE:-matrix_casino}"
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

mkdir -p -- "$BACKUP_DIR"
PARTIAL="$(mktemp "$BACKUP_DIR/.matrix_db.XXXXXX")"
trap 'rm -f -- "$PARTIAL"' EXIT
DESTINATION="$BACKUP_DIR/matrix_db_$STAMP.dump"

if [[ -n "${MATRIX_POSTGRES_CONTAINER:-}" ]]; then
    docker exec "$MATRIX_POSTGRES_CONTAINER" pg_dump -Fc -U "${PGUSER:-postgres}" "$DATABASE_NAME" > "$PARTIAL"
else
    pg_dump -Fc --dbname="$DATABASE_NAME" > "$PARTIAL"
fi

pg_restore --list "$PARTIAL" > /dev/null
mv -n -- "$PARTIAL" "$DESTINATION"
[[ ! -f "$PARTIAL" ]]
printf '%s\n' "$DESTINATION"
