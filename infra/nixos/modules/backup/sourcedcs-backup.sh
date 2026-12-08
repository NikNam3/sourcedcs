#!/usr/bin/env bash
# The nightly off-site backup (docs/wip/DES-NIXOS.md §7), run as root by sourcedcs-backup.service while the
# WireGuard tunnel to the human's backup server is up. One job: collect what the server cannot lose into a fresh
# staging directory, hand it to restic as one snapshot, remove the staging directory.
#
# Collected: every MariaDB database (wiki, casdoor), a fresh dump of the SOT database, and a tar of each volume below,
# all from the same few minutes. Any step that fails stops the backup with one line naming it, and nothing is sent.
# Removing old snapshots is not this script's job: the repository is append-only, retention is the human's backrest plan.
# MariaDB is dumped as the read-only user `backup` (SELECT, SHOW VIEW, TRIGGER, EVENT, LOCK TABLES; made once by the
# human, infra/RUNBOOK.md), not root: its password is BACKUP_DB_PASSWORD in the env file, never the stack's .env. It
# goes to `docker exec` through the environment (-e MYSQL_PWD), never on a command line.
#
# Paths (overridable for infra/tests/backup-script.test.js):
#   SOURCEDCS_BACKUP_ENV      env file (RESTIC_REPOSITORY, RESTIC_PASSWORD, BACKUP_DB_PASSWORD, optional
#                             HEALTHCHECK_URL), root-only, written by the human
#   SOURCEDCS_BACKUP_STAGING  where the staging directories are made
set -euo pipefail
umask 077

ENV_FILE="${SOURCEDCS_BACKUP_ENV:-/var/lib/sourcedcs-backup/env}"
STAGING_ROOT="${SOURCEDCS_BACKUP_STAGING:-/var/lib/sourcedcs-backup/staging}"
VOLUMES=(
  infra_sourcedcs-web-data
  infra_crc-sync-state
  infra_mediawiki-images
  infra_casdoor-conf
  infra_certbot-certs
)

fail() {
  echo "sourcedcs-backup: $*" >&2
  exit 1
}

[ -r "$ENV_FILE" ] || fail "no restic env file at $ENV_FILE"
set -a
# shellcheck disable=SC1090
. "$ENV_FILE"
set +a
[ -n "${RESTIC_REPOSITORY:-}" ] || fail "$ENV_FILE sets no RESTIC_REPOSITORY"

[ -n "${BACKUP_DB_PASSWORD:-}" ] || fail "$ENV_FILE sets no BACKUP_DB_PASSWORD"
export MYSQL_PWD="$BACKUP_DB_PASSWORD"
unset BACKUP_DB_PASSWORD

# One fixed path every night: restic then finds its parent snapshot, and a retention grouped by host and paths sees
# one series. Whatever a killed run left there is cleared first.
staging="$STAGING_ROOT/current"
rm -rf "$staging"
mkdir -p "$staging"
trap 'rm -rf "$staging"' EXIT

docker exec -e MYSQL_PWD mariadb mariadb-dump -ubackup --all-databases --single-transaction --routines --events \
  > "$staging/mariadb.sql" || fail "the mariadb dump failed"
unset MYSQL_PWD

# Its own SOT dump, not sot-backup's 03:00 one: the backup server is on only in the evening (DES-NIXOS §7), and a
# morning dump would leave the day's SOT changes out of the off-site copy. pg_dump runs inside sot-postgres over its
# unix socket (local trust), so no password is needed. Restore it with infra/scripts/sot-restore.sh.
docker exec sot-postgres pg_dump -U sot -d sot -Fc > "$staging/sot.dump" || fail "the SOT dump failed"

for v in "${VOLUMES[@]}"; do
  dir="$(docker volume inspect -f '{{.Mountpoint}}' "$v")" || fail "no volume $v"
  # GNU tar exits 1 when a file changed while it was read (the apps write their state while running); the copy is
  # still a good one. 2 is a real error.
  rc=0
  tar -C "$dir" -cf "$staging/$v.tar" . || rc=$?
  [ "$rc" -le 1 ] || fail "could not tar volume $v"
done

restic backup --host sdcs-prod --tag nightly "$staging" || fail "restic backup failed"
echo "sourcedcs-backup: sent $(ls -1 "$staging" | wc -l) files"

# healthchecks.io tells Discord when a day passes without this ping (a timer that never ran, a server that is down).
# The URL is in the env file, reaches curl through a config descriptor, and is never printed. A failed ping is a
# warning: the backup itself is done.
if [ -z "${HEALTHCHECK_URL:-}" ]; then
  :
elif ! command -v curl >/dev/null; then
  echo "sourcedcs-backup: warning: no curl on PATH, healthchecks.io not pinged" >&2
elif ! curl -fsS -m 10 --retry 3 -o /dev/null --config <(printf 'url = "%s"\n' "$HEALTHCHECK_URL") 2>/dev/null; then
  echo "sourcedcs-backup: warning: could not ping healthchecks.io" >&2
fi
