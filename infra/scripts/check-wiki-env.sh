#!/usr/bin/env bash
# Before the R2 deploy (infra/RUNBOOK.md, "Wiki secrets in .env"), on the server, as root:
#   infra/scripts/check-wiki-env.sh <the old, untracked LocalSettings.php>
# Every wiki key in infra/.env must equal the old file's value, and WIKI_DB_PASSWORD must log in as wikiuser.
# The laptop rehearsal (DES-NIXOS §13) found prod's .env WIKI_DB_PASSWORD was not the wiki's real one: deployed
# like that, the wiki loses its database. Prints key names and ok/DIFFERENT/DENIED only, never a value.
# Exit 0: safe to deploy R2. Exit 1: fix the named keys in .env first.
set -uo pipefail

old="${1:?usage: check-wiki-env.sh <old LocalSettings.php>}"
DOTENV="${SOURCEDCS_DOTENV:-/opt/sourcedcs/infra/.env}"
[ -r "$old" ] || { echo "cannot read $old"; exit 1; }
[ -r "$DOTENV" ] || { echo "cannot read $DOTENV"; exit 1; }

php_val() { grep -m1 -E "$1" "$old" | sed -E "s/.*(=>|=)[[:space:]]*['\"]([^'\"]*)['\"].*/\2/"; }
env_val() { grep -m1 "^$1=" "$DOTENV" | cut -d= -f2-; }

bad=0
same() { # <.env key> <old file's value> <what it was in the old file>
  if ! grep -q "^$1=" "$DOTENV"; then echo "$1: missing from $DOTENV"; bad=1
  elif [ "$(env_val "$1")" = "$2" ]; then echo "$1: ok"
  else echo "$1: DIFFERENT from $3 in $old"; bad=1; fi
}

oidc="$(php_val "^[[:space:]]*'clientSecret'[[:space:]]*=>")"
same WIKI_DB_PASSWORD "$(php_val '^\$wgDBpassword[[:space:]]*=')" '$wgDBpassword'
same WIKI_SECRET_KEY "$(php_val '^\$wgSecretKey[[:space:]]*=')" '$wgSecretKey'
same WIKI_UPGRADE_KEY "$(php_val '^\$wgUpgradeKey[[:space:]]*=')" '$wgUpgradeKey'
same WIKI_OIDC_CLIENT_SECRET "$oidc" "'clientSecret'"
if [ "$(php_val '^\$wgCasdoorSyncClientSecret[[:space:]]*=')" = "$oidc" ]; then
  echo "\$wgCasdoorSyncClientSecret = 'clientSecret' in $old: ok"
else
  echo "\$wgCasdoorSyncClientSecret: DIFFERENT from 'clientSecret' in $old (R2 reads both from one key)"; bad=1
fi

if docker exec -e P="$(env_val WIKI_DB_PASSWORD)" mariadb sh -c 'mariadb -uwikiuser -p"$P" -N -e "select 1"' >/dev/null 2>&1; then
  echo "wikiuser logs in with WIKI_DB_PASSWORD: ok"
else
  echo "wikiuser logs in with WIKI_DB_PASSWORD: DENIED"; bad=1
fi

[ "$bad" = 0 ] && echo "all wiki keys match: safe to deploy R2" || echo "fix the keys above in $DOTENV before the R2 deploy"
exit "$bad"
