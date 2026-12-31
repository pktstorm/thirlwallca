#!/bin/bash
# Nightly database backup. Runs on the server as root from a systemd timer.
# Needs BACKUP_BUCKET and BACKUP_REGION; see docs/backups.md.
set -euo pipefail
umask 077

: "${BACKUP_BUCKET:?}" "${BACKUP_REGION:?}"
DATABASE=${DATABASE:-thirlwall}
METRIC_REGION=${METRIC_REGION:-us-east-1}

work=$(mktemp -d /var/tmp/thirlwall-backup.XXXXXX) # /tmp is held in memory
trap 'rm -rf "$work"' EXIT
dump="$work/backup.dump"

# Dump to a file first, so a failure part-way never uploads half a backup
runuser -u postgres -- pg_dump --format=custom "$DATABASE" >"$dump"

# Read it back: refuse anything unreadable or without the people in it
pg_restore --list "$dump" >"$work/contents"
grep -q "TABLE DATA public persons " "$work/contents" || {
  echo "The backup has no persons table, so it was not uploaded." >&2
  exit 1
}
# A new server's empty database must never become the latest backup
people=$(runuser -u postgres -- psql -qAt -d "$DATABASE" -c 'select count(*) from persons')
if [ "$people" = 0 ]; then
  echo "There is nobody in the database, so it was not backed up." >&2
  exit 1
fi

name="$DATABASE-$(date -u +%Y-%m-%dT%H%M%SZ).dump"
upload() { aws s3 cp --only-show-errors --region "$BACKUP_REGION" "$dump" "s3://$BACKUP_BUCKET/$1/$name"; }
upload daily
if [ "$(date -u +%d)" = 01 ]; then upload monthly; fi

aws cloudwatch put-metric-data --region "$METRIC_REGION" \
  --namespace thirlwall/backup --metric-name DatabaseBackupSucceeded --value 1
echo "Uploaded $name ($(stat -c %s "$dump") bytes)"
