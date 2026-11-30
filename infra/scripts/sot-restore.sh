#!/usr/bin/env bash
# Restores the SOT database from a sot-backup dump (docs/wip/DES-SSOT-P04.md §5.4). Run by a human on the server:
#   infra/scripts/sot-restore.sh /opt/sourcedcs/backups/sot/sot-YYYY-MM-DD.dump
# It stops sot, replaces the database with the dump and writes a new epoch in the same transaction, then starts sot.
# The new epoch makes every client resync every topic: a restored database reuses seqs a client may have seen
# (ADR 0167 §2, the cursor). A failed restore rolls back and leaves the database as it was; sot is started either way.
set -euo pipefail

if [ $# -ne 1 ]; then
  echo "usage: $0 <dump file>" >&2
  exit 2
fi
if [ ! -f "$1" ]; then
  echo "sot-restore: no such file: $1" >&2
  exit 2
fi
# sot-backup writes dumps 0600 as root (they hold user data).
if [ ! -r "$1" ]; then
  echo "sot-restore: cannot read $1 (the dumps are root's: run with sudo)" >&2
  exit 2
fi
dump=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")

# compose runs from infra/, where docker-compose.yml and .env live.
cd "$(dirname "$0")/.."

# The same statement as the core migration's insert (sot/migrations/core/0001_core.sql): meta is key/value text.
# No epoch row fails the whole transaction: a restore without a new epoch would let clients mix two databases' seqs.
new_epoch="do \$\$ begin
  update sot_core.meta set value = gen_random_uuid()::text where key = 'epoch';
  if not found then raise exception 'sot-restore: the dump has no epoch row in sot_core.meta'; end if;
end \$\$;"
# Every sot_* schema goes first, so a dump older than the last migration restores too (--clean drops only what the
# dump holds, and a newer table would block its drop schema).
drop_schemas="do \$\$ declare s text; begin
  for s in select nspname from pg_namespace where nspname like 'sot\\_%' loop
    execute format('drop schema %I cascade', s);
  end loop;
end \$\$;"
psql_sot() { docker compose exec -T sot-postgres psql -U sot -d sot -v ON_ERROR_STOP=1 "$@"; }

# pg_restore turns the dump into SQL inside sot-postgres, before anything stops: a bad dump changes nothing.
sql=$(mktemp)
trap 'rm -f "$sql"' EXIT
docker compose exec -T sot-postgres pg_restore --clean --if-exists -f - < "$dump" > "$sql"

echo "sot-restore: epoch before: $(psql_sot -tA -c "select value from sot_core.meta where key = 'epoch'" || echo unknown)"
docker compose stop sot
trap 'rm -f "$sql"; docker compose start sot' EXIT

# The restore and the new epoch run as one transaction.
{ echo "$drop_schemas"; cat "$sql"; echo "$new_epoch"; } | psql_sot --single-transaction -q > /dev/null

echo "sot-restore: epoch after: $(psql_sot -tA -c "select value from sot_core.meta where key = 'epoch'")"
