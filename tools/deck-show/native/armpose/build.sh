#!/bin/sh
# showarm.dll in the folder given as $1 (default: here) = showsign.c plus armpose.c
set -e
cd "$(dirname "$0")"; OUT=${1:-.}; T=../../../tower-trial
awk 'FNR==NR { add = add $0 "\n"; next } /luaopen_trial\(/ && !put { printf "%s", add; put = 1 } { sub(/\{ "pace", l_pace \}/, "{ \"pace\", l_pace }, { \"anims\", l_anims }, { \"hands\", l_hands }, { \"named\", l_named }"); print }' armpose.c ../showsign.c > "$OUT/showarm.c"
grep -q 'l_named }' "$OUT/showarm.c" || { echo "armpose.c did not go in"; exit 1; }
OUT=$(cd "$OUT" && pwd) T=$T nix develop path:/home/nklx/dev/personal/sourcedcs-crew/tools/dcs-ground/native -c sh -c 'x86_64-w64-mingw32-gcc -O2 -w -shared -static -I$T -I.. -L"$MCF" -o "$OUT/showarm.dll" "$OUT/showarm.c" $T/aircraft.c'
ls -l "$OUT/showarm.dll"
