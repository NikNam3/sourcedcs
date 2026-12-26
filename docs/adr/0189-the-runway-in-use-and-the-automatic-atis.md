# 0189: The runway in use and the automatic ATIS

**Status.** Accepted (2026-12-21). [SOURCE-DEFINED]: `docs/wip/DES-V26.md` §7.1-7.3 and the plan
`docs/wip/V26-PLAN-4A.md` (steps 4-9), approved by the human ("go", 2026-12-21). The human's rulings: the runway in use
is built into the place structure so that the runway change procedure (stage 4) and the runway alerts build on it, with
nothing duplicated. Built on branch `v26-wx`, ships with v2.6.0. **Amends** [0158](0158-the-radio-is-part-of-crc-desktop-position-radios-and-linked-frequencies.md) §5:
the ATIS is no longer a client's loop. The weather it reads is ADR 0188.

## Context

A controller's APRT panel built the ATIS: a runway, a letter and a sky typed by hand, the weather fetched from crc-sync,
and the text posted to `POST /api/atis-transmit` in a loop. `AtisStore` kept one owner per frequency. With the panel
closed or the controller gone, the ATIS went off the air. The runway in use existed only in that panel and in the old
model's `activeRunway`.

## Decision

### 1. The runway in use is a fact on each runway end

- `runwayUse` sits on the `runwayEnd` place, beside `releaseSwitch` (`flight/facts/place/runway-use.js`).
  - States: `NONE`, `ARRIVALS`, `DEPARTURES`, `BOTH`.
  - Value: `approach`, one of `APPROACH_TYPES`, or null.
- One fact per end handles any number of runways, parallels, and split arrival and departure ends, with no second list of ends.
- Kind `set`: by the runway owner (`runwayOwner`, as `runwayStatus`). The approach Position's wish reaches the tower by
  landline; the UI holds no LOA rule.
- Kind `fromWind`: by `world` (§2).
- The rules across places sit in the transition, so world inputs obey them too:
  - an end goes in use only on an `OPEN` runway (`RUNWAY_NOT_OPEN`);
  - an end cannot be in use while the other end of the same pavement is (`OPPOSITE_END_IN_USE`).
- Typed words (`flight/grammar/runway-use.js`):
  - `05 USE [approach]`: BOTH;
  - `05 ARR [approach]`: ARRIVALS;
  - `05 DEP`: DEPARTURES;
  - `05 X USE`: NONE.
- The same words are offered by click on the runway chip (strips header, airport panel), filtered by the dry-run as
  every other word.
- One read: `world-reads.js` `runwayUseOf(world, end)` and `endsInUse(world, field)`. The ATIS, the panel and stage 4
  read through them.
- No migration: `mergePlaces` adds the fact to stored ends at `NONE`. A mission reset starts again from `NONE`.
- What stage 4 adds on top: a runway change is the existing `runwayStatus` edge followed by `runwayUse.set` on the new
  end. It composes two facts and needs no new machine. The runway alerts read `endsInUse`.

### 2. The wind picks the runway once a mission (JO 7110.65 ¶3-5-1 a)

- `flight-runtime/runway-from-wind.js` acts once a mission at each field: when the field's weather is known and every
  end's `runwayUse` is still at version 0.
- At 5 kt or more it puts the end most into the wind in use (`flight/suggest/into-wind.js`: true wind against the
  surveyed `headingTrue`; a tie is no pick).
- Under 5 kt it takes the field's `calmWindEnd` from the facility file ("by facility directive"), else the end most
  into the wind.
- After that the runway is the tower's.

### 3. The ATIS is crc-sync's

- An `atis` fact on the field place (`flight/facts/place/atis.js`):
  - states `OFF_AIR`/`ON_AIR`;
  - values: letter, key, observation time, text and off-air time;
  - writer `world` only.

  It persists, resets with the mission, and reaches the sessions of the field's Facility as every place fact does.
- `atis/loop.js` runs every second (`app/atis-wiring.js`) for every field of every facility file, **whether or not
  anybody works it** (the human, 2026-12-21: a field nobody controls still has its ATIS). For each field it asks
  `atis/on-air.js` why the ATIS is off. The first reason found, in this order:
  1. `NO_FREQUENCY` (the SOT records `<ICAO>/ATIS`, `<ICAO>/ATIS-VHF`)
  2. the weather's reason
  3. `NOT_IN_MISSION`
  4. `NO_MISSION_TIME` (the mission clock runs on wall time, ADR 0079: the broadcast would say it as Zulu, and take the
     fog of the wrong moment)
  5. `NO_VARIATION` (wind not calm and the variation unknown)
  6. the sky's reason (`NO_PRESET_RECORD`)
  7. `NO_RUNWAY_IN_USE`

  With no reason, it broadcasts. On an unstaffed field the runway in use is the one the wind picked, or the last one a
  tower set.
- The letter (`atis/letter.js`, ¶2-9-1 b, ¶2-9-2 b):
  - A new letter on a new official observation, a change of the ends in use, or a runway closed or opened (¶2-9-2: "a
    change in any other pertinent data").
  - **Amended 2026-12-22** (`docs/superpowers/specs/2026-12-22-dynamic-weather-design.md` §9; before it, every step of
    moving fog was a letter, and the time said was the full hour's). The official observation
    (`atis/official-observations.js`) is the live one frozen when it is made, with that time, and that time is what the
    ATIS says. A new one is made:
    - at the routine time (`atisObservationMin` per field, 15-180 minutes of mission time, 60 by default);
    - on an FMH-1 special: the visibility through 3, 2, 1 or 1/2 SM, the ceiling through 3,000, 1,500, 1,000 or 500 ft,
      or a kind of weather starting or ending;
    - for another mission.

    It is held in memory: after a crc-sync restart the ATIS goes on with the next letter and an observation of now. The
    airport panel, the PAR and the runway pick keep the live observation, so the panel can differ from the ATIS.
  - The letters run A to Z and wrap "without regard to the beginning of a new day". After more than 12 hours of wall
    time off the air, back to A.
  - A mission reset keeps the letter: the `atis` fact is defined `acrossReset` (`fact-kit.js`), the one place fact that
    survives a reset, and the new mission's content takes the next letter.
- The text (`atis/text.js`) follows ¶2-9-3's order, in spoken words (NINER, ALFA):
  1. name and letter, the time of the weather;
  2. wind (magnetic), visibility with obstructions to vision and present weather, sky, temperature, altimeter;
  3. with a thunderstorm, the remarks ¶2-9-3 always wants: "LIGHTNING. CUMULONIMBUS." (DCS gives no direction);
  4. approaches and runways in use;
  5. each runway not open (`world-reads.js` `runwaysNotOpen`): "other closures which impact airport operations";
  6. "READ BACK ALL RUNWAY HOLD SHORT INSTRUCTIONS";
  7. "advise on initial contact".

  - There is no dew point (DCS has no humidity), no transition altitude and no hPa: the FAA format has neither.
  - Not modelled: density altitude advisory, MANPADS, laser events, shortened runways, runway condition codes, low
    level wind shear. NOTAMs, PIREPs, bird activity and the hazardous weather statement wait for §7.4.
- `atis/transmitter.js` plays it on the field's frequencies at once, then waits 5 s after the play has finished. A failure
  is warned once per field.
  - **Amended 2026-12-24.** Each field on the air has one SRS connection of crc-sync's own, named `<ICAO> ATIS` and placed
    at the field (`radio/relay-srs-client.js`), open from the first broadcast until it goes off the air. The piper
    container (ADR 0196) speaks the text, line by line (`atis/speech.js`); a line is made once and kept.
  - Before, it went through DCS-gRPC's SRS `Transmit`. That opens an SRS connection for every call and never closes it,
    however the call ends (`srs/src/stream.rs`, up to 0.8.1): 1,300 were open after six hours. No deadline, cancel or
    `async` avoids it, so nothing in crc-sync may call it (`tests/atis-transmitter.test.mjs`).
  - Without `CRCSYNC_PIPER_URL`, or with piper down, the ATIS is silent; the log says so once.

### 4. The wire and the client

- One hub message, `airport-state`, replaces `apt-config` and `atis`. It carries:
  - each airport's observation;
  - the weather's reason;
  - each field's off-air reason;
  - the ATIS frequency records.

  The tick sends it only when it says something new.
- Removed:
  - the client's `aptConfigSet`;
  - `POST /api/atis-transmit` and `GET /api/apt-weather`;
  - `AtisStore`, `apt-config.js` and its shipped `config/apt-config.json`.

  A leftover `state/apt-config.json` is ignored with one warning.
- crc-desktop's dock tab `airport` is the new airport panel (`app/public/js/panels/airport/`). It shows a tab per field
  of the session's hats. Each field has three sections, each one grey line that opens with a click:
  - RUNWAY: the ends in use as the strips header's chips, and the wind on each end;
  - WEATHER: the observation; amber in IFR, orange in LIFR;
  - ATIS: the letter and time, on air or why not, the text, and the two frequencies (set in the FREQUENCIES panel since 2026-12-25, ADR 0171).

  The theater's transition altitude and variation are its footer. The APRT panel (picker, manual weather, ATIS loop) is gone.
- The map's airport popup reads the same observation. The extended centreline follows the panel's field's landing end in use.

## Consequences

- The ATIS is on the air whenever it can say something true, staffed or not, whatever the clients do. When
  it cannot, the panel says why.
- Two controllers never broadcast two ATIS on one frequency, and there is no ownership to keep.
- The runway in use is one fact that the ATIS, the panel, the alerts and the runway change all read. Taking a runway out
  of use takes the ATIS off the air at once.
- Strips carry no ATIS code yet: the sm-s3 state model has no such field. The letter is read in the airport panel.
- The altimetry readout (`QNH` in the tools) still asks DCS-gRPC for the weather at a point; moving it to the observation
  is a later step.
