#!/bin/sh
# showtrial.dll = ../tower-trial/trial.c with more signs (kneeling, wings, launch bar) and a height for a walk order.  showextra.dll = extra.c.
set -e
cd "$(dirname "$0")"
T=../../tower-trial
sed -e 's/"Sign_SetBrakes" }; \/\/ all under 16 letters/"Sign_SetBrakes", "Sign_UnfoldWings", "Sign_LowerLaunchBar", "CrouchU_Loop", "CrouchM_Loop", "CrouchU_SignOk" };/' \
    -e 's/g < 0 || g >= 4 ||/g < 0 || g >= 9 ||/' \
    -e 's/20\.1494140625, r, 1 }/lua.tonumber(s, 7) > 0 ? lua.tonumber(s, 7) : 20.1494140625, r, 1 }/' "$T/trial.c" > showtrial.c
# the run test: pace.c goes in before the entry function, and into its table
awk 'FNR==NR { pace = pace $0 "\n"; next } /luaopen_trial\(/ && !put { printf "%s", pace; put = 1 } { sub(/\{ "manual", l_manual \}/, "{ \"manual\", l_manual }, { \"pace\", l_pace }"); print }' pace.c showtrial.c > showtrial.tmp && mv showtrial.tmp showtrial.c
grep -q 'l_pace }' showtrial.c && grep -q '^static int l_pace' showtrial.c || { echo "pace.c did not go in"; exit 1; }
grep -q '"CrouchU_Loop"' showtrial.c && grep -q 'g >= 9' showtrial.c && grep -q 'lua.tonumber(s, 7) > 0' showtrial.c || { echo "trial.c has changed: the edits did not take"; exit 1; }
nix develop path:/home/nklx/dev/personal/sourcedcs-crew/tools/dcs-ground/native -c sh -c "
  x86_64-w64-mingw32-gcc -O2 -w -shared -static -I$T -L\"\$MCF\" -o showtrial.dll showtrial.c $T/aircraft.c
  x86_64-w64-mingw32-gcc -O2 -Wall -Wno-cast-function-type -shared -static -o showextra.dll extra.c"
ls -l showtrial.dll showextra.dll
# showface2.dll = showtrial plus face.c (where the server has a man, and setting which way he faces)
awk 'FNR==NR { add = add $0 "\n"; next } /luaopen_trial\(/ && !put { printf "%s", add; put = 1 } { sub(/\{ "pace", l_pace \}/, "{ \"pace\", l_pace }, { \"face\", l_face }"); print }' face.c showtrial.c > showface2.c
grep -q 'l_face }' showface2.c || { echo "face.c did not go in"; exit 1; }
nix develop path:/home/nklx/dev/personal/sourcedcs-crew/tools/dcs-ground/native -c sh -c "x86_64-w64-mingw32-gcc -O2 -w -shared -static -I$T -L\"\$MCF\" -o showface2.dll showface2.c $T/aircraft.c"
ls -l showface2.dll
