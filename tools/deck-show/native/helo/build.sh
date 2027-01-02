#!/bin/sh
# showhelo.dll beside this file, and test.exe for test.sh. A DLL loaded in DCS cannot be overwritten there: give a later build another name ($1, without .dll; the entry stays luaopen_showhelo)
set -e
cd "$(dirname "$0")"
OUT=$(basename "${1:-showhelo}" .dll); export OUT
T=../../../tower-trial nix develop path:/home/nklx/dev/personal/sourcedcs-crew/tools/dcs-ground/native -c sh -c '
  x86_64-w64-mingw32-gcc -O2 -Wall -Wextra -Wno-cast-function-type -shared -static -I$T -L"$MCF" -o "$OUT.dll" showhelo.c helo.c $T/aircraft.c
  x86_64-w64-mingw32-gcc -O2 -Wall -Wno-cast-function-type -static -I$T -L"$MCF" -o test.exe test.c helo.c
  x86_64-w64-mingw32-objdump -p "$OUT.dll" | grep "DLL Name"'
ls -l "$OUT.dll"
