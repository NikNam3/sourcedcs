# 0219: A ship is a place, with catapults of her own

**Status.** Accepted (2026-12-26). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` and its state page
`2026-12-26-carrier-state-machines/`, approved by the human on 2026-12-26; backend step 1 of 8
(`docs/superpowers/plans/2026-12-26-carrier-backend-1-ship-states.md`). Extends [0177](0177-flight-strips-are-faa-facts-on-one-flight-record.md) and
[0172](0172-roles-in-the-facility-files-receivers-and-topology-on-the-wire.md).

## Context

The carrier needs states of her own: when jets launch and land, whether the landing area and each catapult are open, the Case and the
Delta. The state model already has places with facts (a runway end, a field), an engine with undo, history, restart, permissions and a
wire. The human asked for no structure twice and for something later Navy work can build on.

## Decision

1. **The ship is a place** (`CVN72`), **each catapult one too** (`CVN72/CAT1`), made from the optional `ships` of a facility file. How
   many ships and catapults there are is the file's word; no rule counts them. There is no carrier store, wire or permission check:
   what a runway end has, a ship has.
2. **Each catapult has its own state** (human): with a window for both, those clear of the landing area launch while others land.
   Which ones are clear is said in the file, not in a rule.
3. **The air plan is one fact with a list of windows**, not a place for each: windows come and go while the mission runs, places come
   from a file. One change can move several windows, and undo takes it back whole.
4. **The clock only asks** (`src/flight/ship/due.js`): a pure list of what is due, sent by the world feed as every other world event.
   A window that opens late keeps its full length and pushes the next ones back; one not open after an hour is dropped (`local`).
5. **What is not measured closes nothing.** The ship's motion is a lookup, null after a restart: nothing opens then, and nothing that
   was open is shut. A turn, or the ship's loss, shuts everything.
6. **Undo brings back no state that may not stand now.** A fact whose states depend on another record gives `mayStand`; undo asks it.
   Without it, taking back `SEC` on catapult 3 would have made it launch across a landing area in use.

## Not taken

- `runwayStatus` for the landing area: a runway is never "ready", and its CLOSED means works; the two share no transition.
- The SOT's bookings for the windows: those run on real time and are made on the website; these are mission time, moved by the clock
  and ended by a jet on its way down.
- One state for the whole deck (the first design): it cannot say "1 and 2 launch, 3 and 4 do not".

## Consequences

- The Positions' roles gain `CV_BRIDGE`, `CV_HANDLER`, `CV_STRIKE`. The wire protocol number stays: no message or key is new.
- No facility file with a ship is shipped, so nothing changes for a controller yet.
- `holdsShip` (`src/flight/ship/reads.js`) already reads the flight's fact `recovery`, which step 2 makes.
- Open for later steps: the ship's measured motion and landings (3), the route and how late she is (4), what stands on the deck (6).
