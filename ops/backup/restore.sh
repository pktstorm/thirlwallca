#!/bin/bash
# Replaces the live database with a backup. Runs on the server as root:
#   restore.sh FILE
# The current database is renamed, not deleted, so this can be undone.
set -euo pipefail

file=$(realpath "${1:?usage: restore.sh FILE}")
cd / # somewhere the postgres user can read
DATABASE=${DATABASE:-thirlwall}
OWNER=${OWNER:-thirlwall}
SERVICE=${SERVICE:-thirlwall-api}
stamp=$(date -u +%Y%m%d%H%M%S)
new="${DATABASE}_restoring_$stamp"
old="${DATABASE}_before_$stamp"
sql() { runuser -u postgres -- psql -qAt -v ON_ERROR_STOP=1 "$@"; }

# Restore beside the live database, which keeps running until this has worked
runuser -u postgres -- createdb --owner="$OWNER" "$new"
if ! runuser -u postgres -- pg_restore --exit-on-error --dbname="$new" <"$file"; then
  runuser -u postgres -- dropdb "$new"
  echo "The backup could not be restored. The live database was not touched." >&2
  exit 1
fi
people=$(sql -d "$new" -c 'select count(*) from persons')
if [ "$people" = 0 ]; then
  runuser -u postgres -- dropdb "$new"
  echo "There is nobody in that backup. The live database was not touched." >&2
  exit 1
fi
echo "Restored $people people. Switching over."

systemctl stop "$SERVICE"
trap 'systemctl start "$SERVICE"' EXIT
sql -d postgres <<SQL
select pg_terminate_backend(pid) from pg_stat_activity
  where datname in ('$DATABASE', '$new') and pid <> pg_backend_pid();
begin;
alter database "$DATABASE" rename to "$old";
alter database "$new" rename to "$DATABASE";
commit;
SQL
echo "Done. The previous database is still on the server as $old."
