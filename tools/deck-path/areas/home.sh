#!/bin/sh
# sh home.sh <bench.cjs arguments>   the same on the home PC (Ryzen 7 5800X, 16 threads), in the home folder, deck-bench: copied there first, only what is needed
H=${DECK_HOME_PC:?the home PC as user@address}; cd "$(dirname "$0")" || exit 1; O="-o BatchMode=yes -o ConnectTimeout=8 -o ControlMaster=auto -o ControlPath=$HOME/.ssh/cm-home -o ControlPersist=30m"
[ -n "$2" ] || exit 2
P=$(for a in "$@"; do case $a in *.json) echo "$a";; esac; done | sort -u)
ssh $O $H 'if not exist deck-bench mkdir deck-bench' && tar czf - --exclude=node_modules *.cjs areas.json "$2" "$3" $P | ssh $O $H 'tar xzf - -C deck-bench' || exit 1
ssh $O $H "cd deck-bench && node bench.cjs $(printf '"%s" ' "$@")"
