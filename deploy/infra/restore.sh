#!/usr/bin/env bash
# Restore one database from an R2 backup into a NEW database (never overwrites an existing one).
#
#   ./restore.sh                                  list backups
#   ./restore.sh 2026-12-13_1956 loveable          → database "loveable_restored"
#   ./restore.sh 2026-12-13_1956 loveable mycopy   → database "mycopy"
#
# To make the restored copy live: stop the app (docker compose -f ../loveable/compose.yaml stop api worker),
# rename the databases in psql (ALTER DATABASE loveable RENAME TO loveable_old;
# ALTER DATABASE loveable_restored RENAME TO loveable;), then start the app again.
set -euo pipefail
cd "$(dirname "$0")"

WORK="$(mktemp -d)"
source ./r2.sh
trap 'rm -rf "$WORK" "$R2_RCLONE_ENV"' EXIT

if [ $# -lt 2 ]; then
  echo "Backups in r2:$R2_BUCKET/backups (newest last):"
  rclone lsf "r2:$R2_BUCKET/backups" --dirs-only | sed 's#/$##'
  echo; echo "Usage: $0 <backup> <db> [target_db]"
  exit 0
fi

STAMP="$1"; DB="$2"; TARGET="${3:-${2}_restored}"
psql() { docker compose exec -T postgres psql -U admin -tA "$@"; }

if [ "$(psql -c "select 1 from pg_database where datname = '$TARGET'")" = "1" ]; then
  echo "Database '$TARGET' already exists. Pick another name or drop it first." >&2
  exit 1
fi

echo "==> Downloading backups/$STAMP/$DB.dump"
rclone copy "r2:$R2_BUCKET/backups/$STAMP/$DB.dump" /data -q
[ -s "$WORK/$DB.dump" ] || { echo "Not found: backups/$STAMP/$DB.dump" >&2; exit 1; }

echo "==> Restoring into '$TARGET'"
docker compose exec -T postgres createdb -U admin -O "$DB" "$TARGET" 2>/dev/null \
  || docker compose exec -T postgres createdb -U admin "$TARGET"
docker compose exec -T postgres pg_restore -U admin -d "$TARGET" --no-owner --role="$DB" --exit-on-error \
  < "$WORK/$DB.dump" 2>/dev/null \
  || docker compose exec -T postgres pg_restore -U admin -d "$TARGET" --no-owner --exit-on-error < "$WORK/$DB.dump"

echo "==> Done. Tables in '$TARGET': $(psql -d "$TARGET" -c "select count(*) from information_schema.tables where table_schema = 'public'")"
