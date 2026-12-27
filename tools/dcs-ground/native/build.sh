#!/bin/sh
# Builds source_ground.dll beside this file. In tools/dcs-ground/native: nix develop path:. -c sh build.sh [name.dll]
set -e
cd "$(dirname "$0")"
x86_64-w64-mingw32-gcc -O2 -Wall -Wextra -Wno-cast-function-type -shared -static -L"$MCF" -o "${1:-source_ground.dll}" source_ground.c aircraft.c tower.c deck.c
