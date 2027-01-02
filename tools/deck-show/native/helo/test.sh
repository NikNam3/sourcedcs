#!/bin/sh
# test.exe in Wine in bubblewrap: no network, no home folder, only the Nix store and a throwaway copy of the two files (as ../../../ground-trial/native/test.sh)
cd "$(dirname "$0")"
W=$(dirname "$(readlink -f "$(command -v wine)")")
T=$(mktemp -d "${TMPDIR:-/tmp}/helo-wine.XXXXXX"); trap 'rm -rf "$T"' EXIT
cp ../../../ground-trial/dll/AIFM.dll test.exe "$T/"
bwrap --unshare-all --die-with-parent --new-session --clearenv --setenv PATH "$W" --setenv HOME /work --setenv WINEPREFIX /work/prefix --setenv WINEDEBUG -all --setenv WINEDLLOVERRIDES 'winemenubuilder.exe=d;mscoree=d;mshtml=d' \
  --ro-bind /nix/store /nix/store --proc /proc --dev /dev --tmpfs /tmp --bind "$T" /work --chdir /work "$W/wine" test.exe 2>&1 | grep -vE "^wine:|^Fontconfig|XDG_RUNTIME"
