#!/bin/sh
# test.c in Wine in bubblewrap: no network, no home folder. $1 = folder with copies of edCore.dll (of the server); needs the two Nix shells of tools/dcs-ground/native (compiler) and ground-trial/native (Wine)
set -e
cd "$(dirname "$0")"; DLLS=$(cd "$1" && pwd); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT; export T
sed 's/GetProcAddress(GetModuleHandleA("lua.dll"), "lua_tolstring")/fakeText/' rec.c > "$T/rec.c"; cp mail.c test.c fake_* "$T/"; sed -i 's/^#include "mail.c"/static const char *fakeText(lua_State *s, int i, size_t *l) { *l = strlen(str); return str; }\n&/' "$T/test.c"
sed "s/0x7ff000000000ull/0x7fffffffffffull/" ../../../tower-trial/memory.h > "$T/memory.h"; M=$(cd ../../../tower-trial && pwd); export M # Wine puts its memory higher than Windows does
nix develop path:/home/nklx/dev/personal/sourcedcs-crew/tools/dcs-ground/native -c sh -c 'cd $T; C="x86_64-w64-mingw32-gcc -w -static -L$MCF"; $C -shared -o Flight.dll fake_flight.c fake_flight.def; $C -shared -o Inter.dll fake_inter.c fake_inter.def; echo "void zlibVersion(void){} void crc32(void){} void deflate(void){} void inflate(void){}" > z.c; $C -shared -o zlib1.dll z.c; echo "void lua_x(void){}" > l.c; $C -I. -I$M -o test.exe test.c'
cp "$DLLS/edCore.dll" "$DLLS/lua.dll" "$T/"
nix develop path:/home/nklx/dev/personal/local-stack/ground-trial/native -c sh -c 'bwrap --unshare-all --die-with-parent --new-session --clearenv --setenv PATH "$SANDBOX_WINE" --setenv HOME /work --setenv WINEPREFIX /work/prefix --setenv WINEDEBUG -all --setenv WINEDLLOVERRIDES "winemenubuilder.exe=d;mscoree=d;mshtml=d" --ro-bind /nix/store /nix/store --proc /proc --dev /dev --tmpfs /tmp --bind "$T" /work --chdir /work "$SANDBOX_WINE/wine" test.exe 2>&1' | grep -vE "^wine:|^Fontconfig|XDG_RUNTIME"
