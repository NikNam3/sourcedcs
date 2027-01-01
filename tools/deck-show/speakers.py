#!/usr/bin/env python3
"""python3 -I speakers.py: a copy of the test mission with sound descriptions (sdef) in four places, each with a different call, to see
   whether a player's DCS finds one of them for the ship's loudspeakers."""
import zipfile
from pathlib import Path

A = Path(__file__).resolve().parent / 'assets'
SOURCE, TARGET = A / 'CRCLAB_deckshow.miz', A / 'CRCLAB_speakers.miz'
sdef = lambda wave: f'wave = "{wave}"\ngain = 1.0\ninner_radius = 30\nouter_radius = 600\n'.encode()
sound = lambda name: (A / f'sdcs_{name}.ogg').read_bytes()
FILES = {
    'l10n/DEFAULT/sdcs_v1.sdef': sdef('l10n/DEFAULT/sdcs_foul'),
    'l10n/DEFAULT/sdcs_v2.sdef': sdef('sdcs_land'),
    'Sounds/sdef/Effects/sdcs_v3.sdef': sdef('Effects/sdcs_v3'), 'Sounds/Effects/sdcs_v3.ogg': sound('launch'),
    'sdef/sdcs_v4.sdef': sdef('sdcs_v4'), 'sdcs_v4.ogg': sound('recovery'),
}
with zipfile.ZipFile(SOURCE) as a, zipfile.ZipFile(TARGET, 'w', zipfile.ZIP_DEFLATED) as b:
    for item in a.infolist():
        data = a.read(item)
        if item.filename == 'l10n/DEFAULT/mapResource':
            text = data.decode().rstrip()
            cut = text.rindex('}')
            data = (text[:cut] + ''.join(f'    ["ResKey_sdcs_v{i}_sdef"] = "sdcs_v{i}.sdef",\n' for i in (1, 2)) + text[cut:] + '\n').encode()
        b.writestr(item, data)
    for name, data in FILES.items():
        b.writestr(name, data)
print(TARGET.name, len(FILES), 'files added')
