# Step 4, pilot voices: what the trial settled

Plan: `2026-12-22-center-overflights-2-and-4.md`, "Step 4". Design: `../specs/2026-12-22-center-overflights-design.md` §8.

- **Voices (human, 2026-12-22):** civil flights speak with `en_US-l2arctic-medium` (24 speakers, foreign accents, CC BY-NC 4.0),
  military ones with `en_US-libritts_r-medium` (904 speakers, CC BY 4.0). The military talks a little faster and more
  aggressively (human). Trial speed: `length_scale` 0.88 for everyone; the military gets a lower one, as a setting.
- **The speaker** comes from the flight's id alone, so a restart keeps it.
- **Piper** `piper-tts==1.9.2` (GPL-3.0, so it stays a container of its own, reached over HTTP). `piper` is deprecated as an
  import name, use `piper_tts`. Output 22,050 Hz mono 16 bit.
- **Models are never committed.** The image downloads them at build time from a pinned revision of
  `huggingface.co/rhasspy/piper-voices` and checks their SHA-256. Credits for both sets go into the image's README.
- **Measured** (laptop): 370 MB with one model, about 470 MB peak after several; a 6.5 s call takes 2.7 s on 2 cores, 5.1 s on one.
  A Docker `cpus` quota makes it much slower (threads throttled), so limit by `cpu_shares` or threads. The server has 2
  cores and about 2.6 GB free. One call is made at a time, and it is made during the pilot's delay.
- **onnxruntime** tries to send telemetry: switch it off if it can be, and keep the container on the `internal` network only.
- **SRS audio**: Opus, 48 kHz mono, 40 ms frames (`radio-audio-constants.js` says why). Encoding belongs in the Piper
  container; crc-sync has no Opus encoder and gets none.
