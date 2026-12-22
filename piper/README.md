# piper

The simulated pilots' text to speech (`docs/adr/0196`): text in, Opus frames as SRS sends them out. Only crc-sync asks it, over the
stack's inner network; it has no key, no port to the outside, no state and no way out.

```
POST /speak   {"text": "...", "model": "en_US-l2arctic-medium", "speaker": 1234, "speed": 1.14, "sound": "plain"}
              -> the frames (48 kHz mono, 40 ms, 32 kbit/s), each behind its length (16 bits, big endian)
GET  /healthz -> 200 {"models": [...]}
```

Any `speaker` number is one of the model's speakers. `speed` 1 is as the model speaks, more is faster. `sound` is `plain`, or
`hard`: thin, with the consonants forward and every syllable equally loud, like a cockpit radio.

Every voice has a steady rhythm, a livelier melody than Piper's default and no pause above 0.07 s. These were chosen by ear and are
constants in `voices.py` and `sound.py`; what a pilot's voice is (model, speakers, speed, sound) is crc-sync's `config/voices.json`.

| File | Job |
|---|---|
| `server.py` | the requests |
| `voices.py` | the voice models (`piper-tts`) |
| `sound.py` | the pauses and the hard sound (numpy) |
| `opus.py` | 48 kHz and Opus (libopus) |

```bash
python3 piper/tests/test_server.py          # the requests, over a fake voice; needs only Python
python3 piper/tests/test_sound.py           # the pauses and the hard sound; needs numpy
docker build -t piper piper                 # fetches the two models, about 155 MB
docker run --rm -p 127.0.0.1:5000:5000 piper
CRCSYNC_PIPER_URL=http://127.0.0.1:5000     # for a crc-sync outside the stack
```

`PIPER_THREADS` (default 1) is how many CPU threads one call takes. Both models loaded, the process needs about 300 MB.

## Licences and credits

The models are not in this repo. The image fetches them from one fixed revision of
[rhasspy/piper-voices](https://huggingface.co/rhasspy/piper-voices) and checks their SHA-256.

- **en_US-l2arctic-medium** (civil pilots): trained on [L2-ARCTIC](https://www.isca-speech.org/archive/interspeech_2018/zhao18b_interspeech.html),
  G. Zhao et al., "L2-ARCTIC: A Non-native English Speech Corpus", Interspeech 2018. **CC BY-NC 4.0: no commercial use.**
- **en_US-libritts_r-medium** (military pilots): trained on [LibriTTS-R](http://www.openslr.org/141/), Y. Koizumi et al., 2023.
  CC BY 4.0.
- **piper-tts** ([OHF-Voice/piper1-gpl](https://github.com/OHF-Voice/piper1-gpl)): GPL-3.0-or-later. The Python here runs in one process
  with it, so the image as a whole is under the GPL; its source is this folder and the packages in `requirements.txt`. crc-sync
  only talks to it over HTTP.
- libopus: BSD.
