#!/bin/sh
# sh home-par.sh <workers> <script> <crc-sync folder> - <variants or -> <plan …>   par.cjs on the home PC
H=${DECK_HOME_PC:?the home PC as user@address}; cd "$(dirname "$0")" || exit 1; O="-o BatchMode=yes -o ConnectTimeout=8 -o ControlMaster=auto -o ControlPath=$HOME/.ssh/cm-home -o ControlPersist=30m"
P=$(for a in "$@"; do case $a in *.json) echo "$a";; esac; done | sort -u)
tar czf - --exclude=node_modules *.cjs areas.json "$3" $P | ssh $O $H 'tar xzf - -C deck-bench' && ssh $O $H "cd deck-bench && node par.cjs $(printf '"%s" ' "$@")"
