#!/usr/bin/env bash
# sourcedcs-notify "<text>": one message to the admin channel's Discord webhook (docs/wip/DES-NIXOS.md §12).
# The webhook URL is a password and lives only in a root-only file the human writes (/var/lib/sourcedcs-notify/webhook,
# one line). It reaches curl through a config file descriptor, never the command line, and is never printed.
# Exit 0: sent. Exit 1: not sent, with the reason and the text on stderr (the journal keeps it).
set -euo pipefail
umask 077

WEBHOOK_FILE="${SOURCEDCS_NOTIFY_WEBHOOK:-/var/lib/sourcedcs-notify/webhook}"
text="${1:-}"
[ -n "$text" ] || { echo "usage: sourcedcs-notify <text>" >&2; exit 2; }

if [ ! -r "$WEBHOOK_FILE" ]; then
  echo "sourcedcs-notify: no webhook in $WEBHOOK_FILE; not sent: $text" >&2
  exit 1
fi
url="$(head -n 1 "$WEBHOOK_FILE" | tr -d '[:space:]')"
if [ -z "$url" ]; then
  echo "sourcedcs-notify: no webhook in $WEBHOOK_FILE (empty); not sent: $text" >&2
  exit 1
fi

# Discord takes up to 2,000 characters; mentions are off so a message can never ping anyone.
body="$(jq -cn --arg c "${text:0:1900}" '{content: $c, allowed_mentions: {parse: []}}')"
if ! curl -fsS -m 15 --retry 3 -o /dev/null -H 'Content-Type: application/json' \
  --config <(printf 'url = "%s"\n' "$url") --data-binary "$body" 2>/dev/null; then
  echo "sourcedcs-notify: the webhook refused or did not answer; not sent: $text" >&2
  exit 1
fi
