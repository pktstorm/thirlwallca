#!/bin/bash
# Backs up and restores a scratch database for real, with a stand-in for AWS.
# Needs root and a local PostgreSQL. Never touches a database it didn't create.
set -euo pipefail
here=$(cd "$(dirname "$0")" && pwd)
work=$(mktemp -d)
chmod 755 "$work"
export DATABASE="backup_test_$$" OWNER=postgres SERVICE=none
export BACKUP_BUCKET=bucket BACKUP_REGION=nowhere STORE="$work/store"
pg() { runuser -u postgres -- "$@"; }
sql() { pg psql -qAt -v ON_ERROR_STOP=1 -d "$DATABASE" -c "$1"; }
cleanup() {
  pg psql -qAt -d postgres -c "select datname from pg_database where datname like '${DATABASE}%'" |
    while read -r db; do pg dropdb "$db"; done
  rm -rf "$work"
}
trap cleanup EXIT
fail() { echo "FAIL: $1" >&2; exit 1; }

mkdir "$work/bin" "$STORE"
cat >"$work/bin/aws" <<'AWS'
#!/bin/bash
[ -z "${AWS_BROKEN:-}" ] || exit 1
if [ "$1 $2" = "s3 cp" ]; then
  mkdir -p "$STORE/$(dirname "${7#s3://}")"; cp "$6" "$STORE/${7#s3://}"
else echo "$*" >>"$STORE/metrics"; fi
AWS
# shellcheck disable=SC2016
printf '#!/bin/bash\necho "$*" >>"$STORE/systemctl"\n' >"$work/bin/systemctl"
chmod +x "$work/bin/"*
export PATH="$work/bin:$PATH"

pg createdb "$DATABASE"
"$here/backup.sh" 2>/dev/null && fail "uploaded a backup with no people in it"
[ ! -e "$STORE/metrics" ] || fail "reported success for an empty database"

sql "create table persons(name text)"
"$here/backup.sh" 2>/dev/null && fail "uploaded a backup of an empty tree"
[ ! -e "$STORE/bucket" ] || fail "left an empty backup behind"
pg pg_dump --format=custom "$DATABASE" >"$work/nobody"

sql "insert into persons values ('Zoë'), ('Arthur')"
AWS_BROKEN=1 "$here/backup.sh" 2>/dev/null && fail "ignored a failed upload"
"$here/backup.sh"
grep -q DatabaseBackupSucceeded "$STORE/metrics" || fail "did not report success"
backup=$(find "$STORE/bucket/daily" -name '*.dump')

sql "delete from persons"
echo broken >"$work/broken"
"$here/restore.sh" "$work/broken" 2>/dev/null && fail "accepted a broken backup"
"$here/restore.sh" "$work/nobody" 2>/dev/null && fail "accepted a backup with nobody in it"
[ ! -e "$STORE/systemctl" ] || fail "stopped the site for a useless backup"

"$here/restore.sh" "$backup"
[ "$(sql "select string_agg(name, ',' order by name) from persons")" = "Arthur,Zoë" ] || fail "people did not come back"
[ "$(cat "$STORE/systemctl")" = $'stop none\nstart none' ] || fail "the site was not restarted"
kept=$(pg psql -qAt -d postgres -c "select count(*) from pg_database where datname like '${DATABASE}_before_%'")
[ "$kept" = 1 ] || fail "the previous database was not kept"
echo "PASS"
