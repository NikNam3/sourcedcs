# ADR 0236: The Air Boss lights the deck, and PRIFLY has one row for each job

Status: accepted (human, 2026-12-29, on a mockup). Step 1 built; steps 2 and 3 below are not.

## Decision

1. **`deckLights` is a place fact of a ship**: AUTO (the usual), OFF, NAV, LAUNCH, RECOVERY; written by the Air Boss, `LIGHTS <word>`. It is saved with the ship.
2. **DCS is told by its own mission command** `a_set_carrier_illumination_mode(unit id, mode)`: -2 off, -1 automatic, 0 navigation, 1 launch, 2 recovery. It runs in the mission's trigger environment, reached with
   `net.dostring_in` through DCS-gRPC's hook service, so it needs no SourceGround hook. `src/flight-runtime/ships/deck-lights.js` says it once, again after ten seconds when it was not taken, and anew after a mission load.
3. **PRIFLY is laid out by job**: WINDOW, LAUNCH, RECOVERY, NEXT, LIGHTS, one row each; MIN WIND stands at the wind. The keys are below the wind display, and beside it from 700 px. No key was taken away.

## To come, as approved

- A panel DECK LIGHTS with the 17 single lights (`airbossLightControl` in DCS's ship file). Their names are not in the server's files.
- FLIGHT DECK: a click on a blast deflector or an empty elevator moves it. The picture shows them as they really are in DCS, and what a press would get in the way of. The elevators go through the record the deck algorithm keeps and the elevator mod's lock: DCS's own tower raises a lowered elevator after two seconds.

## Does this duplicate any existing or new system?

Searched in the code: nothing set a ship's lights or deflectors. BEACON and DECK STATUS of PRIFLY are readings and permission to land, not lighting, and stay. The order to DCS has the shape of `ships/dcs-case.js` (asks), but
tells instead of asking and needs another environment; the two share only finding the ship's id in DCS, and those are two different ids.

## Consequences

Seen in DCS on the live server on a carrier of our own, all five by a connected player. With SourceGround missing the lights still work. Pressing the key that is lit does nothing.
