#!/bin/sh
# showacls.dll = ../showsign.c with acls.c. Builds here only; nothing is uploaded.
set -e
cd "$(dirname "$0")"
T=../../../tower-trial
cc -Wall -Wno-unused -fsanitize=address,undefined -o /tmp/test_keys.$$ test_keys.c && /tmp/test_keys.$$; rm -f /tmp/test_keys.$$
awk 'FNR==NR { add = add $0 "\n"; next } /luaopen_trial\(/ && !put { printf "%s", add; put = 1 } { sub(/\{ "pace", l_pace \}/, "{ \"pace\", l_pace }, { \"acls\", l_acls }, { \"lock\", l_lock }, { \"unlock\", l_unlock }, { \"landing\", l_landing }"); print }' acls.c ../showsign.c > showacls.c
grep -q 'l_landing }' showacls.c || { echo "acls.c did not go in"; exit 1; }
nix develop path:/home/nklx/dev/personal/sourcedcs-crew/tools/dcs-ground/native -c sh -c "x86_64-w64-mingw32-gcc -O2 -Wall -Wno-cast-function-type -Wno-misleading-indentation -Wno-unused -shared -static -I. -I$T -L\"\$MCF\" -o showacls.dll showacls.c $T/aircraft.c"
ls -l showacls.dll
