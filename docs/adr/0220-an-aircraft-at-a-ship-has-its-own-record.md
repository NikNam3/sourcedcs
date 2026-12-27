# 0220: an aircraft at a ship has its own record, tied to its flight

Date: 2026-12-26. Status: accepted (human, 2026-12-26: "keep the flight record as it is and add a linked record on top that stores
the ship specific data").

## Context

A jet at the carrier needs facts no airfield flight has: its catapult, its place in the stack, its pass at the deck. The first
plan put them on the flight record, where every flight at every field would have carried them. A jet can also be on deck
without a flight, and one jet may fly two flights in an evening.

## Decision

The world holds a third kind of record, `shipAircraft` (id `sa<n>`), beside flights and places: one aircraft at one ship.

- It keeps its ship, side number, type, DCS unit and the id of the flight it flies as, and later its facts `launch` and `recovery`
  (carrier backend 2). Nothing the flight has is kept twice: callsign, track, controller, frequency and altitude are read from the flight.
- It uses the engine as it is: facts, writer rules, effects, undo, saving, retirement and archive. A record's facts are found by its
  `kind` in one table (`record-shape.js` `REGISTRY`).
- `side`, `unit` and `flightId` can change later, as one change of type `link`, which undo takes back.
- One ACTIVE record for each DCS unit, and one for each side number at a ship (`SHIP_AIRCRAFT_EXISTS`).
- When its flight ends, one in the air ends with it, so nothing holds the ship for a jet that is gone; one on deck only loses the
  flight. When the ship aircraft ends, the flight goes on.
- In a formation each stays tied to its own flight record and is read as the lead's flight; a split ties it to the new record.
- Only sessions on a ship's Positions are sent her aircraft and the flights they fly as (`wire/ship-view.js`), those flights even
  when the Position is no party of them.
- The handler, STRIKE, MARSHAL and the Air Boss make, tie and end them. No message or typed word does it yet; they come with
  `launch` and `recovery`.

The name is not "sortie": tactical may want that word.

## Rejected

- Everything on the flight record: ship facts on every airfield flight, and no place for a jet without a flight.
- A separate record in place of the flight: callsign, handoffs, frequencies and track binding would be built a second time.

## Consequences

Wire protocol 18. A `flight-world.json` without such records starts with none. An older crc-sync refuses a file that holds one.

## Amendment, 2026-12-26: linking, launch and recovery

- **A ship aircraft always means a real aircraft.** A filed plan makes a flight record only. The system ties the two by the DCS unit (the flight's bound track); a link made by hand is never changed by it. The table of all cases is in the plan of carrier backend 2.
- A jet listed, launched or coming back without a flight gets one from the system, with a beacon code (local): `engine/create.js` takes a world input for it. Its callsign is DCS's, else the side number; none is made beside an ACTIVE flight with that callsign.
- `launch` and `recovery` are two facts of the ship aircraft. Going around stays the flight's `pattern`; ABOARD and DIVERTED are reasons the ship aircraft ends. TAXI is a mark, because `surface` is one for a flight of several aircraft.
- The Air Boss may write `pattern` for a flight at her ship when no field is named (`writer-rules.js`).
- A flight ends `ABOARD` with the last of its aircraft (`ship-aircraft/end.js`); marked AGAIN, both records go on and the jet is on the launch list. `DIVERTED` and `GONE` leave the flight as it is.
- Two aircraft on one flight stay one flight while they have one approach time; with two times, the one that is not the flight's track gets a flight of its own (effect 45). A formation joined with FORM needs X FORM first.
- A grammar word belongs to a kind of record (`flight`, `place`, `shipAircraft`), so `HOLD` or `UP` on a ship aircraft takes nothing from a flight's words.
- Built 2026-12-26 with effects 41 to 47 and the ticker `ship-aircraft`. Until DCS sensing is built (carrier backend 3) nothing sends `off`, `seen`, `passed` or `ABOARD`.
- A ship aircraft on deck keeps no flight that has gone without it (`ship-aircraft/over.js`), and an undo never ties one to a flight that is over.

## Amendment, 2026-12-27: a visitor she cannot see

(human, 2026-12-27.) A flight finds its track by its beacon code. A player without SRS, with the transponder off or on a wrong code has none, so a visitor sent
down has a ship aircraft without a DCS unit while the jet itself comes in as one nobody knows. That made two records, a second flight, and one
of them held the ship for ever. `ship-aircraft/unlocated.js` names the two:

- **Unlocated**: in the air, its flight without a track. **Unidentified**: on its way back without a flight while she waits for an unlocated one.
  An unidentified one gets no flight of its own.
- **They are joined** (`join.js`) when DCS calls the jet what the visitor is called and only one such is there, when the flight's code appears on it, or by
  `LINK`. The visitor's record stays, with its approach time and fuel, and takes over what the jet did. With another callsign nothing is guessed.
- **An unlocated one does not hold the ship for ever.** Each unidentified jet that lands counts as one of those she waits for (`recovery.doubt`), so with
  two on their way and one aboard she is still held for one. Until somebody says which it was, those are marked `MAYBE_ABOARD`, also one that
  has only called. One found in the air or sent to its divert field was not the one that landed; one that reports on its way is not either.
- **The radar learns nothing by it.** The flight gets no track: its label comes with the code or a controller's Bind, as at an airfield.
- Not covered: a stranger that got a flight before the visitor was handed over keeps it; `LINK` joins the ship's records, and its flight is dropped by hand.

## Amendment, 2026-12-27: windows, due regard, the ship's numbers, and what is sent

- **A window with jets waiting for it is not dropped by accident.** `CLOSE W1` and `X WIN W1` are refused with `JETS_WAITING` and how many, and taken with
  `CFM` (`ship/waiting.js`). A waiting jet keeps its approach time and is marked `TIME_OFF` when that lies in no landing window any more. A Delta takes the
  times away (effect 46) and ends when nobody waits without one (effect 48).
- **Due regard is a fact of the flight**, `dueRegard` (7110.65 1-2-1), not of the ship aircraft: any State aircraft over the high seas may have it. `DUE`, by who
  controls him: refused on the ground, over land and within 12 NM of a coast; where the coast is not known it is taken and the answer says so. Nobody separates him then,
  `separation.js` answers `DUE_REGARD`, the conflict alert leaves him out, and radar service ends (effect 49). `X DUE`, or a clearance with radar contact,
  ends it (effect 50), and so does the landing (effect 51). Flying back to the coast does not.
- **The ship's numbers are a fact of the ship**, `shipNumbers`: the marshal radial (`MRAD`), the departure radial (`DRAD`), the divert fields (`DIV`).
  Untouched, the marshal radial is opposite the final bearing; that is measured (ADR 0223), so there is none while she is not on the wind. The ship's
  planned course (carrier backend 4b) will give it before. Magnetic.
- **A ship's Position has no `sections`.** Its list is the aircraft at her, so with `[]` it may still make, send, take and cover (`facility/schema.js`);
  a Position that is not at a ship may not.

## Amendment 2026-12-27: callsigns

- The flight the system makes takes the callsign of the DCS slot. `CS CHEVY11` on the jet's row gives it another (`ship-aircraft/rename.js`), by those who may `LINK`. It is one history item and can be undone.
- A filed plan's flight that a Position of the ship has, on the ground and without a jet, is taken by the jet on the launch list with its callsign (`ship-aircraft/filed.js`). With `CS` too; the flight the system had made then ends.
- A filed plan's callsign is not changed at the ship: the plan is amended.
- STATUS BOARD writes event, side number, callsign and fuel state by a press on the value.

## Amendment 2026-12-27: the launch

- **Departure has a flight from the catapult on, in every Case** (CV NATOPS 5.13, 5.13.2.1). The draft of 2026-12-25 had PRIFLY in Case I; it had no source, and PRIFLY has no key to hand
  a flight to FACSFAC. The flight the system makes for a jet on its way out is Departure's (`link-due.js`), and one another Position of the ship has goes to Departure when the jet
  leaves the deck (effect 56). The Case still decides VFR or IFR, and who has a jet that comes down: PRIFLY in Case I. An unstaffed DEPARTURE is covered as any Position is.
- **A jet on the list without an event goes in the next launch** (effect 57), when that is planned or when the jet is listed after it. Its catapult stays, unless others land across it
  then. While a launch without an event comes first, who has none goes in that one. A recovery tanker takes no event: it goes by the windows (ADR 0225).
- **What HANDLER said is not fought over.** An event he gave is never changed while its window is to come. No word takes the event alone away: `X LIST` takes the jet off the list, and it stays off until
  it is listed again. The effect answers a change and does not ask once a second, so there is nothing that would put back what he took away.
- **The flight the system makes is military**: who uses her deck flies a State aircraft (7110.65 1-2-1), so `DUE` is offered. 7110.65 4-7-4 (a military single-piloted jet changes no frequency
  low or in a turn) does not hold for a change to a Position at a ship: jets come down to her and change over low, by the Navy's own procedures (`facts/frequency.js`).
