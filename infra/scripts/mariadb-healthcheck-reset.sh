#!/usr/bin/env bash
# After MariaDB is restored from a full dump (the nightly backup's mariadb.sql), its `healthcheck` user carries the old
# server's password, which the new volume's /var/lib/mysql/.my-healthcheck.cnf does not know: the container stays
# unhealthy and casdoor, the wiki and nginx never start (found in the laptop rehearsal, DES-NIXOS §13).
# This sets a new letters-and-digits password on the healthcheck user and in that file. Run on the server, as a user
# in the docker group, from anywhere:
#   infra/scripts/mariadb-healthcheck-reset.sh
# It logs in as root with the container's MYSQL_ROOT_PASSWORD (.env), which must be the real root password: after
# a restore that is the old server's root password. Prints no password.
set -euo pipefail
docker exec mariadb sh -c '
  set -eu
  cnf=/var/lib/mysql/.my-healthcheck.cnf
  pw="$(head -c 48 /dev/urandom | base64 | tr -dc A-Za-z0-9 | head -c 32)"
  for h in localhost 127.0.0.1 ::1; do
    MYSQL_PWD="$MYSQL_ROOT_PASSWORD" mariadb -uroot -e "ALTER USER IF EXISTS healthcheck@\"$h\" IDENTIFIED BY \"$pw\""
  done
  sed -i "s/^password=.*/password=$pw/" "$cnf"
  healthcheck.sh --connect --innodb_initialized
'
echo "mariadb-healthcheck-reset: healthcheck user and $(basename /var/lib/mysql/.my-healthcheck.cnf) agree again"
