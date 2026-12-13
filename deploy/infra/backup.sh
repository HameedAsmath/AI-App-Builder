#!/usr/bin/env bash
# Nightly backup: dump every database in the shared Postgres and upload it to R2, keep 30 days.
#   ~/apps/loveable/deploy/infra/backup.sh        (cron runs this nightly: crontab -l)
#
# Uses the R2 key the Loveable app already has, so no new secret is needed.
# Backups go to  <R2_BUCKET>/backups/<UTC date_time>/ :
#   globals.sql   roles/users          <db>.dump   one per database
# Restore with:  ./restore.sh <date_time> <db>
set -euo pipefail
cd "$(dirname "$0")"

KEEP_DAYS="${KEEP_DAYS:-30}"
STAMP="$(date -u +%Y-%m-%d_%H%M)"
WORK="$(mktemp -d)"
source ./r2.sh
trap 'rm -rf "$WORK" "$R2_RCLONE_ENV"' EXIT   # always clean up, even on failure

# 1. Dump: roles first, then every real database (custom format = compressed)
docker compose exec -T postgres pg_dumpall -U admin --globals-only > "$WORK/globals.sql"
for db in $(docker compose exec -T postgres psql -U admin -tAc \
    "select datname from pg_database where not datistemplate and datname <> 'postgres'"); do
  docker compose exec -T postgres pg_dump -U admin -Fc "$db" > "$WORK/$db.dump"
  [ -s "$WORK/$db.dump" ] || { echo "empty dump for $db" >&2; exit 1; }
done

# 2. Upload, then check every file arrived with the right size
rclone copy /data "r2:$R2_BUCKET/backups/$STAMP" -q
rclone check /data "r2:$R2_BUCKET/backups/$STAMP" --one-way --size-only -q

# 3. Retention: delete backups older than KEEP_DAYS
rclone delete "r2:$R2_BUCKET/backups" --min-age "${KEEP_DAYS}d" -q || true

echo "$(date -u '+%F %T') OK backups/$STAMP: $(cd "$WORK" && ls | tr '\n' ' ')($(du -sh "$WORK" | cut -f1))"
