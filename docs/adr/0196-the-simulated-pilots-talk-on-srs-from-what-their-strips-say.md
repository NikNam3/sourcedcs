# 0196: The simulated pilots talk on SRS, from what their strips say

**Status.** Accepted (2026-12-22), amended by [0214](0214-every-transition-says-what-a-simulated-pilot-does.md). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-22-center-overflights-design.md` §8 and
`docs/superpowers/plans/2026-12-22-center-overflights-2-and-4.md`, "Step 4", approved by the human on 2026-12-22, with what the
voice trial settled (`2026-12-22-center-overflights-4-voices-brief.md`). Built on branch `voices`. **Extends**
[0194](0194-an-automatic-controller-types-on-strips-and-traffic-is-simulated-by-crc-sync.md), whose step 1 had no voices, and
[0160](0160-the-relay-is-crc-sync-and-overlapping-link-groups-merge-into-networks.md): crc-sync has a second user of its SRS
client.

## Context

A controller who works a Center gets overflights that fly as their strips say, in silence. A real pilot calls on a new frequency
and reads back what they were told, and that readback is how a controller hears a mistake. The strips already hold everything a
pilot could say.

## Decision

1. **A third hub, that only reads.** `crc-sync/src/voices/` reads the flight store and sends sound. It writes no fact, types
   nothing and adds nothing to a strip. The traffic and the automatic Center do not know it, and only
   `src/app/voices-wiring.js` requires it (`tests/voices-parts.test.mjs`). One way through: strip, text, sound, SRS.
2. **A call has no text of its own.** It holds which facts were instructed and what they were before; the words are the difference
   to the strip as it is, worked out each tick until the moment the call goes on the air. So an instruction undone is no
   difference and is not said, a replaced one is said as it is now, and several on one line, or typed while the pilot "thinks",
   are one call. An instruction given again as it was is said again: only an undo unsays.
   How high the aircraft is, the pilot says as last looked at, at most 30 s ago: a climb alone does not change the words, or
   their sound would never be ready.
3. **Only where a human works** (`who-works.js`, the one answer to that): a readback to the Position that gave the instruction, a
   first call to the Position the flight is SENT to. Automatic or nobody, silence. A sign-off drops what waits; a call on the
   air is finished. A first call is made once per frequency change, not at all when the Position confirms the flight first,
   and again after a restart of crc-sync while the strip still says SENT.
4. **The order's words** (JO 7110.65 2-1-17, 2-4-16 to 2-4-20, 4-2-1, 4-4-6, 4-5-7, 4-6-1, 5-6-2, 5-7-2, 5-7-4; AIM 4-4-7 b, 5-3-1
   b 2). What has no words is logged and not said: approaches, climb-outs, VFR-on-top, "descend via" (the strip does not name
   the arrival). Numbers go digit by digit, "niner" included (2-4-17). For an airline's flight number the order's rule is pairs
   ("Turkish six forty-three"); single digits are what the note of 2-4-20 allows "for clarity", and how the voice trial
   spoke. The ATIS and the pilots share the spoken digits and letters (`src/spoken.js`).
5. **Civil on VHF, military on UHF**; a Position with one band only is called on that one, one without a frequency not at all,
   logged once.
6. **Its own SRS connections, through the shared client and pool** (`relay-srs-client.js`, `srs/connection-pool.js`), named
   `CRC PILOTS`. The relay ignores what its own connections send, so a call sent through the relay's would never reach a linked
   frequency. From another client, with a retransmission count of 0, the relay hears it and sends it once to the linked
   frequencies; its copy has a count of 1 and goes no further (`tests/voices-srs.test.mjs`).
7. **A queue per frequency, one call at a time over all.** A call waits until its frequency has been quiet for `gapS`; the
   connections are tuned to the pilots' frequencies to hear that, the relay's copies included. A busy frequency holds up only
   its own calls. Two calls never overlap, even on two frequencies: a receiver tells voices apart by the sending client, and
   two calls on linked frequencies would start on top of each other. A readback that finds no gap for a minute is dropped.
8. **The speech is made in a container of its own** (`piper/`), GPL-3.0 and Python, asked over HTTP one call at a time while the pilot
   "thinks". Only crc-sync reaches it, on a network of their own without a way out. Down, slow or wrong is silence, logged once
   until it answers. Without `CRCSYNC_PIPER_URL` there are no voices.
9. **Settings are `config/voices.json`**, not part of `traffic.json`: the model, speakers, speed and sound of civil and military
   voices, the delays, what callsign letters and Facilities are called. The speaker comes from the flight's id, so a flight
   sounds the same after a restart: one of the list, or of all the model has where there is none.
10. **The sound was chosen by ear** (human, 2026-12-23). For everybody, constants in `piper/`: Piper's random sound lengths are off
    (they made pilots hesitate inside an instruction), a pause inside a call is at most 0.15 s (0.07 s until 2026-12-26: the human heard a pilot out of breath), and the melody varies more than
    Piper's default (0.9 instead of 0.333). The military talk at 1.1 (1.35 sounded good in the samples and slurred over the live SRS), with one of sixteen speakers, and `hard`:
    high-pass, a lift around 3 kHz, compressor and limiter, like a cockpit radio. The request names the sound; the container
    knows no military. It is done in numpy there, so the image needs no ffmpeg.

## Does it duplicate anything?

| Needed | Uses |
|---|---|
| who works a Position | `flight-runtime/who-works.js` |
| what changed on a strip | the flight store's items; no copy of a strip is kept, only the facts before an open call |
| when a "contact … at (fix)" is due | `conditionMet` in `flight/control-triggers.js`, taken out of `triggerMet` |
| SRS client, pool, channel keys | `radio/relay-srs-client.js` (with a name of its own), `radio/srs/`, `radio/relay-decision.js` |
| a Position's frequencies, bands | `frequencies/service-frequencies.js`, `radio/bands.js` |
| spoken digits, letters, heights | `spoken.js`, taken out of `atis/text.js` |
| text to speech | `speech/piper.js`, since 2026-12-24 the ATIS's too (ADR 0189): DCS-gRPC's, which the ATIS used, leaves an SRS connection open for every call |

`flight/cleared-path.js` says where a strip sends an aircraft; the voices ask only what changed, so they do not need it and do not
work a path out.

## Consequences

- A controller hears what the strip says, not what they said: a slip of the tongue is not caught, a slip of the keyboard is.
- Whoever types what they never said hears it read back too.
- One frequency can wait for another's call to end, a few seconds. With many busy Centers that queue would show first.
- crc-sync is on one more Docker network. The image is about 790 MB and needs about 300 MB of memory.
- The civil voice's licence is CC BY-NC 4.0: no commercial use (`piper/README.md`).
- "Say again" is in it since 2026-12-25: `SAY` on the strip has the pilot repeat its last call on that frequency, word for word
  (`voices/repeats.js`). It is no instruction and changes no fact, so it never reaches the grammar or the store.
- Not in it: a pilot who answers what a controller says aloud, voices for real players, wrong readbacks.

## Amendment 2026-12-25: a call goes out ahead of its time

A hold-up in crc-sync or on the way to the listener was heard as a gap inside a word: crc-desktop waits 80 ms for a frame. A call is whole before it
begins, so `radio/play-frames.js` (the pilots and the ATIS) now sends each frame up to 120 ms early. The lead is won at the start, and won back
after a hold-up, with a frame every 30 ms: still never several at once. The speech itself was measured (16 voices, three sentences): no pause
above 0.2 s.
