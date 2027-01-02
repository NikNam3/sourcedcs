#!/bin/sh
# sh build-split-all.sh <repo> <name> [processes]: build-split.mjs in parts side by side, the same file as in one go
set -e; cd "$(dirname "$0")"; n=${3:-12}; PARTS=$(mktemp -d); export PARTS
for k in routes pairs; do i=0; while [ $i -lt $n ]; do PART=$k:$i:$n nice -n 19 node build-split.mjs "$1" "$2" & i=$((i+1)); done; wait; done
PART=join:0:$n node --max-old-space-size=4000 build-split.mjs "$1" "$2"
