#!/bin/sh
# showtilt.dll = showtrial.c, its `tell` given an 11th number: the tilt in degrees, +x end up
set -e
cd "$(dirname "$0")"; T=../../../tower-trial
python3 -I - <<'PY'
t = open('../showtrial.c').read()
a = 'double p[16] = { cos(h), 0, sin(h), 0, 0, 1, 0, 0, -sin(h), 0, cos(h), 0, x, y, z, 1 }; force(m, p); set(m, v);'
assert t.count(a) == 1, 'tell not found'
t = t.replace(a, 'double q = lua.tonumber(s, 11) * 0.017453292519943; if (!(fabs(q) < 0.35)) q = 0; double p[16] = { cos(h) * cos(q), sin(q), sin(h) * cos(q), 0, -cos(h) * sin(q), cos(q), -sin(h) * sin(q), 0, -sin(h), 0, cos(h), 0, x, y, z, 1 }; force(m, p); set(m, v);')
open('showtilt.c', 'w').write(t)
PY
OUT=$(pwd) T=$T nix develop path:/home/nklx/dev/personal/sourcedcs-crew/tools/dcs-ground/native -c sh -c 'x86_64-w64-mingw32-gcc -O2 -w -shared -static -I$T -I.. -L"$MCF" -o "$OUT/showtilt.dll" "$OUT/showtilt.c" $T/aircraft.c'
rm showtilt.c
ls -l showtilt.dll
