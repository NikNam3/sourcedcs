#!/bin/sh
# sh alone.sh <crc folder> <variants or -> [rows]   alone.cjs on all 16 plans on the home PC, summed per variant
cd "$(dirname "$0")" || exit 1; X=$(mktemp); timeout 105 sh home-par.sh 14 alone.cjs "$1" - "$2" $(ls -S t8/*.json) t7/m-4-40.json r7/R-4.json > "$X"
echo "$2" | tr ';' '\n' | while read -r v; do [ "$v" = - ] && v=; echo "== $v"; grep "^##$v##" "$X" | sed 's/^##[^#]*##//' > "$X.1"; grep -h FAILED "$X.1"; python3 -I sum-alone.py "${3:-0}" < "$X.1" | cut -c1-330; done; cp "$X" last-alone.txt
