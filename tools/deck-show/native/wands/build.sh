#!/bin/sh
# showwands3.dll in the folder given as $1 (default: here) = showsign.c plus wands.c, mail.c and rec.c (showwands.dll and showwands2.dll are older ones, loaded on the server)
set -e
cd "$(dirname "$0")"; OUT=${1:-.}; T=../../../tower-trial
cat wands.c mail.c rec.c > wands-all.c; awk 'FNR==NR { add = add $0 "\n"; next } /luaopen_trial\(/ && !put { printf "%s", add; put = 1 } { sub(/\{ "pace", l_pace \}/, "{ \"pace\", l_pace }, { \"wands\", l_wands }, { \"lit\", l_lit }, { \"crewis\", l_crewis }, { \"wandnet\", l_wandnet }, { \"wandback\", l_wandback }, { \"mails\", l_mails }, { \"states\", l_states }, { \"event\", l_event }, { \"rec\", l_rec }, { \"tape\", l_tape }, { \"again\", l_again }"); print }' wands-all.c ../showsign.c > "$OUT/showwands3.c"
grep -q 'l_wandnet }' "$OUT/showwands3.c" || { echo "wands.c did not go in"; exit 1; }; rm wands-all.c
OUT=$(cd "$OUT" && pwd) T=$T nix develop path:/home/nklx/dev/personal/sourcedcs-crew/tools/dcs-ground/native -c sh -c 'x86_64-w64-mingw32-gcc -O2 -w -shared -static -I$T -I.. -L"$MCF" -o "$OUT/showwands3.dll" "$OUT/showwands3.c" $T/aircraft.c'
ls -l "$OUT/showwands3.dll"
rm "$OUT/showwands3.c"
