#!/usr/bin/env python3
"""The sounds and pictures of the show, and a copy of a mission that holds them: players install nothing.
   python3 -I assets.py SOURCE.miz [--deck-crew]      -> assets/sdcs_*.ogg|png and assets/<SOURCE>-show.miz"""
import shutil, struct, subprocess, sys, zipfile, zlib
from pathlib import Path

HERE = Path(__file__).resolve().parent
OUT = HERE / 'assets'
DEV = Path.home() / 'dev/personal'
VOICES, WHISTLE = DEV / 'local-stack/voices/models', DEV / 'carrier-mission/deck50/sound/crclab_whistle.ogg'
IMAGE = 'local-piper-trial'


def calls():
    js = "import('./features/words.mjs').then(m=>console.log(Object.entries(m.CALLS).map(([k,v])=>k+'\\t'+v).join('\\n')))"
    return dict(line.split('\t') for line in subprocess.run(['node', '-e', js], cwd=HERE, capture_output=True, text=True, check=True).stdout.splitlines())


def voices():
    say = ("import wave,sys\nfrom piper import PiperVoice\nv=PiperVoice.load('/v/en_US-ryan-medium.onnx')\n"
           "for a in sys.argv[1:]:\n n,t=a.split('=',1)\n with wave.open(f'/o/{n}.wav','wb') as w: v.synthesize_wav(t,w)\n")
    subprocess.run(['docker', 'run', '--rm', '--network', 'none', '--user', f'{shutil.os.getuid()}', '--security-opt', 'label=disable', '--cpus', '2', '-v', f'{VOICES}:/v:ro', '-v', f'{OUT}:/o',
                    '--entrypoint', 'python3', IMAGE, '-c', say, *[f'{k}={v}' for k, v in calls().items()]], check=True)
    for k in calls():
        subprocess.run(['ffmpeg', '-y', '-loglevel', 'error', '-i', OUT / f'{k}.wav', '-c:a', 'libvorbis', OUT / f'sdcs_{k}.ogg'], check=True)
        (OUT / f'{k}.wav').unlink()
    shutil.copy(WHISTLE, OUT / 'sdcs_whistle.ogg')


def card(name, strokes, colour):
    """A stick figure of a director, 256 px, thick lines, on a dark square."""
    n = 256
    px = [bytearray((20, 24, 28, 215) * n) for _ in range(n)]
    body = [((128, 70), (128, 165)), ((128, 165), (96, 232)), ((128, 165), (160, 232)), ((114, 42), (142, 42)), ((114, 66), (142, 66)), ((114, 42), (114, 66)), ((142, 42), (142, 66))]
    for (x0, y0), (x1, y1), c in [(a, b, (235, 235, 235)) for a, b in body] + [(a, b, colour) for a, b in strokes]:
        steps = max(abs(x1 - x0), abs(y1 - y0)) + 1
        for i in range(steps + 1):
            x, y = round(x0 + (x1 - x0) * i / steps), round(y0 + (y1 - y0) * i / steps)
            for yy in range(y - 5, y + 6):
                px[yy][(x - 5) * 4:(x + 6) * 4] = bytes((*c, 255)) * 11
    chunk = lambda t, d: struct.pack('>I', len(d)) + t + d + struct.pack('>I', zlib.crc32(t + d))
    data = zlib.compress(b''.join(b'\0' + bytes(r) for r in px))
    (OUT / f'sdcs_{name}.png').write_bytes(b'\x89PNG\r\n\x1a\n' + chunk(b'IHDR', struct.pack('>IIBBBBB', n, n, 8, 6, 0, 0, 0)) + chunk(b'IDAT', data) + chunk(b'IEND', b''))


def cards():
    arm = lambda side, elbow, hand: [((128, 90), (128 + side * elbow[0], elbow[1])), ((128 + side * elbow[0], elbow[1]), (128 + side * hand[0], hand[1]))]
    card('ahead', arm(-1, (55, 90), (45, 30)) + arm(1, (55, 90), (45, 30)), (120, 220, 120))
    card('stop', arm(-1, (45, 45), (0, 14)) + arm(1, (45, 45), (0, 14)), (240, 90, 80))
    card('left', arm(1, (55, 90), (100, 90)) + arm(-1, (50, 100), (38, 40)), (240, 200, 70))
    card('right', arm(-1, (55, 90), (100, 90)) + arm(1, (50, 100), (38, 40)), (240, 200, 70))
    card('start', arm(1, (45, 45), (20, 12)) + arm(-1, (45, 110), (10, 120)), (110, 180, 255))
    card('over', arm(1, (55, 88), (105, 80)) + arm(-1, (5, 100), (-105, 80)), (235, 235, 235))
    card('cut', arm(1, (45, 70), (-20, 62)) + arm(-1, (40, 125), (45, 165)), (240, 90, 80))


def mission(source, is_deck_crew):
    target = OUT / f'{source.stem}-show.miz'
    files = sorted(OUT.glob('sdcs_*'))
    with zipfile.ZipFile(source) as a, zipfile.ZipFile(target, 'w', zipfile.ZIP_DEFLATED) as b:
        for item in a.infolist():
            data = a.read(item)
            if item.filename == 'l10n/DEFAULT/mapResource':
                text = data.decode().rstrip()
                cut = text.rindex('}')
                more = ''.join(f'    ["ResKey_{f.stem}_{f.suffix[1:]}"] = "{f.name}",\n' for f in files)
                data = (text[:cut] + more + text[cut:] + '\n').encode()
            if item.filename == 'mission' and is_deck_crew:
                assert b'["deck_crew"] = false' in data, 'no deck crew option in this mission'
                data = data.replace(b'["deck_crew"] = false', b'["deck_crew"] = true')
            b.writestr(item, data)
        for f in files:
            b.write(f, f'l10n/DEFAULT/{f.name}')
    print(target, len(files), 'files added')


if __name__ == '__main__':
    OUT.mkdir(exist_ok=True)
    voices()
    cards()
    mission(Path(sys.argv[1]).resolve(), '--deck-crew' in sys.argv)
