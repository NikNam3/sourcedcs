#!/bin/sh
# The SOT's nightly backup (docs/wip/DES-SSOT-P04.md §5.4), run by the sot-backup service in postgres:17-alpine.
# Every day at 03:00 UTC: pg_dump -Fc into $BACKUP_DIR/sot-YYYY-MM-DD.dump, then remove dumps older than $KEEP_DAYS
# days. A failed dump logs one line and the loop waits for the next night; old dumps stay until a dump succeeds.
# The connection comes from PGHOST, PGUSER, PGPASSWORD and PGDATABASE. `sh backup.sh prune` only prunes (for the test).
# Dumps hold user data: only their owner reads them (0600).
umask 077
BACKUP_DIR="${BACKUP_DIR:-/dumps}"
KEEP_DAYS="${KEEP_DAYS:-14}"
DAY=86400

# The time in seconds since 1970; NOW fixes it for the test.
now() { echo "${NOW:-$(date -u +%s)}"; }

# Removes sot-YYYY-MM-DD.dump files dated before the KEEP_DAYS newest days (today counts as one), and any
# .sot-*.dump.part a killed dump left behind.
prune() {
  rm -f "$BACKUP_DIR"/.sot-*.dump.part
  oldest=$(date -u -d "@$(( $(now) - (KEEP_DAYS - 1) * DAY ))" +%Y%m%d)
  for f in "$BACKUP_DIR"/sot-????-??-??.dump; do
    [ -e "$f" ] || continue
    d=$(basename "$f" .dump | sed 's/^sot-//; s/-//g')
    if [ "$d" -lt "$oldest" ]; then
      rm -f "$f" && echo "sot-backup: removed $(basename "$f")"
    fi
  done
}

# One dump, written under a temporary name so a failed dump never looks like a good one.
dump() {
  name="sot-$(date -u -d "@$(now)" +%Y-%m-%d).dump"
  part="$BACKUP_DIR/.$name.part"
  if err=$(pg_dump -Fc -f "$part" 2>&1) && mv -f "$part" "$BACKUP_DIR/$name"; then
    echo "sot-backup: wrote $name"
    return 0
  fi
  rm -f "$part"
  echo "sot-backup: dump failed: $(echo "$err" | head -n 1)"
  return 1
}

if [ "$1" = "prune" ]; then
  prune
  exit 0
fi

# sh as PID 1 ignores SIGTERM while a foreground sleep runs: sleep in the background and wait, so `docker stop` works.
trap 'exit 0' TERM INT
while true; do
  wait=$(( (3 * 3600 - $(now) % DAY + DAY) % DAY ))
  [ "$wait" -eq 0 ] && wait=$DAY
  echo "sot-backup: next dump in ${wait}s"
  sleep "$wait" &
  wait $!
  dump && prune
done
