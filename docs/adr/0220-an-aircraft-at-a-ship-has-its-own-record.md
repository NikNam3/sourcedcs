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

Wire protocol 17. A `flight-world.json` without such records starts with none. An older crc-sync refuses a file that holds one.
