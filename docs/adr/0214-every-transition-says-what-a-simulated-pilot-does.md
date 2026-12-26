# 0214: Every transition says what a simulated pilot does with it

**Status.** Accepted (2026-12-25). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-25-simulated-pilots-design.md`, approved by the
human on 2026-12-25 ("make sure you stay FAA correct all the way"), its step 1. Built on branch `arrivals`, flown
in the live DCS on 2026-12-25 with a stand-in for the radio (crossings, a hold, a clearance limit, the automatic Center clearing it on). **Amends**
[0196](0196-the-simulated-pilots-talk-on-srs-from-what-their-strips-say.md) (the words, and who makes which call) and
[0197](0197-inside-the-map-dcs-flies-the-overflights.md) (when DCS gets a new way).

## Context

A controller could type anything on a simulated flight. What the aircraft did with it and what its pilot said were two lists in two
places, and neither was complete: a crossing was read back and not flown, a clearance limit was flown past, `STAR` was taken in
silence. The arrivals add approaches, landings and go-arounds to that.

## Decision

1. **One word per transition**, `pilot`, on the flight fact or relation itself: `FLIES`, `SAYS`, `NOTHING` or `CANNOT`, or a function
   of the arguments and the flight's role in a relation (`src/flight/pilot-word.js`). crc-sync does not start without it.
2. **`CANNOT` is refused** (`PILOT_UNABLE`) when a controller types it on a simulated flight, also when that flight is the other one
   in a relation. The world, effects and grants are not asked. Approach, landing, go-around and pattern are `CANNOT` until the arrivals.
3. **What is flown stays one function of the strip** (`cleared-path.js`). It now knows two more things:
   - crossings (4-5-7 c, d; AIM 4-4-10): the crossing first, then the assigned altitude, descending up to 3,000 ft/min for it
     (`local`). One the flight cannot make, or at a fix it is not going to, is answered "unable to cross".
   - the clearance limit (4-6-1, 4-6-2; AIM 5-3-8): with route after it the aircraft holds there, right turns, on the course it came by.
     The route's last fix holds nobody: the overflights fly out over it. An automatic Center clears such a flight on.
   A holding aircraft slows 3 minutes before the fix (AIM 5-3-8), not as soon as it has the hold.
4. **The words** (AIM 5-3-1, 5-3-3): a new altitude reports leaving the old one; a crossing comes before the altitude; a holding fix or
   limit is reported with time and altitude, and leaving it in the readback; `ADV` is "change to advisory frequency approved" (4-8-8);
   an airport is said by its name. The AIM has "level (altitude)" in the first call; it is left out (human): nobody says it.
5. **A pilot's own calls** are `voices/own-calls.js`, readbacks `voices/calls.js`, what both share `voices/saying.js`. All later
   traffic builds on these; there is no second way from an instruction to a voice.
6. **The contract is a test** (`tests/pilot-contract.test.mjs`): every command of `docs/strip-commands.md`, typed on a simulated flight,
   does what its word says.

## What the FAA texts took out of the design

- Climb-out instructions said in advance ("in the event of a missed approach") to a flight that lands: `CO` is for a low approach or a
  touch-and-go (4-8-12). A go-around flies the published missed approach (4-8-9) or what is given with it (`GA RH 040`, 3-8-1).
- `ENT` said to a pilot: 9-3-1 and 9-3-4 have no phrase for it.
- "At pilot's discretion" as a wait: the pilot may start at once (AIM 4-4-10).

## Consequences

- A new flight transition or relation needs its word, and an example in `docs/strip-commands.md` or a line in the contract test.
- A crossing at the fix a flight holds at counts for as long as it holds: it crosses the fix on every turn. A new altitude ends it.
- A human Center that types a limit on an overflight must clear it on, as with a real one.
- Not said yet: position, ATIS and request on the first call to an Approach. That comes with the arrivals.

## Amendment 2026-12-25: what the aircraft cannot do, and what ground cannot have

- A speed beyond the type (`limits` in `config/traffic.json`) or an altitude below the highest ground within 4 NM plus 1,000 ft
  (14 CFR 91.177) is answered with "unable" and the limit (P/CG UNABLE). The aircraft goes on as before; the strip keeps what was
  typed, since that is what the controller said (`src/traffic/limits.js`).
- Nothing in the air is handed or sent to ground control (`STILL_AIRBORNE`; 3-1-3). Once the strip has it landed it may go,
  whatever the track says. This holds for every flight, not only a simulated one.

## Where the types' speed limits come from (2026-12-26)

`limits` in `config/traffic.json` stays about 20 knots and Mach 0.02 inside what the type may fly (Vmo/Mmo), so that a pilot never
accepts a speed on the edge. None of it is read from a flight manual; what is marked "open" has no source and stays local until someone has one.

| Type | Vmo / Mmo | Source |
|---|---|---|
| B744 | 375 / 0.92 | the 747's type certificate data sheets (FAA A20WE, UK CAA) |
| A388 | 340 / 0.89 | pilots' study cards |
| A333 | Mach 0.86; the knots open | a pilots' forum |
| B738, A320 | open | - |
| C17 | 350 KCAS / 0.825 clean | study cards on section 5 of the flight manual |
| K35R | 350 / 0.85 | study cards for the RC-135; other places say 0.825 and 0.90 |
| C130 | Mach 0.64; the knots open | C-130H1 operating limits card |
| E3TF | Mach 0.78 as its highest speed; the knots open | an AWACS veterans' page |

The lowest speeds (`minKt`) are local: a clean aircraft's slowest speed depends on its weight, which no strip knows.
