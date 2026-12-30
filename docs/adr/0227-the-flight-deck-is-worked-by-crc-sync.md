# ADR 0227: The flight deck is worked by crc-sync

Date: 2026-12-27 · Status: accepted (branch `carrier-facsfac`), decision 2 only for jets that are no aircraft of the mission since ADR 0229 · CV NATOPS 5.1, 5.10, 7.1; the approved mockup of FLIGHT DECK; builds on ADR 0219 (ship aircraft, windows), 0223 (what is measured), 0224 (the queue) and 0226 (the panels)

## Decision

1. **A ship's deck is worked only if her facility file has `deckPlan`** (`crc-sync/src/facility/schema-ship-deck.js`): the deck's plan by name and the air wing's jets. DCS shows them only with
   `"orders": true`; without it there are no cold jets, on the panel either, AUTO does nothing, and pilots are listed, given a catapult and told to taxi by hand. The shipped file has `false`.
2. **A cold jet is a display object of DCS that is taken away and put down again, never moved.** On 2026-12-26 the human watched the live server: objects placed many times a second flicker, and each one that appears makes
   DCS send the ship anew, so that she jumps. So a jet is gone when its tow begins and stands in its new place when the tow is over, and DCS gets one change in five seconds (`src/flight-runtime/ships/deck/`).
3. **Two facts of the ship.** `deckJets`: what the deck is set for, every jet of the wing with its state (STANDING, TOWED, RIDING, HANGAR, OUT) and every elevator with its own; one fact, because a ride changes a jet and an
   elevator together. `deckCrew`: AUTO, as is usual, or MANUAL. The respot has no state: it runs while jets are to be towed.
4. **The geometry is data**, `src/flight/ship/deck/plans/nimitz.js`; another ship is another file. The rules on it (room, ways, what a respot moves, spots, what blocks a catapult) are pure, `src/flight/ship/deck/`.
5. **Everybody asks the same question for what is worked out** (`flight/ship/deck-view.js`): the spot of the next player, the room for the next landing, blocked catapults, the landing area, the time a respot takes. The panel
   shows it; it works nothing out about the deck.
6. **HANDLER's Position has it, covered downwards by BRIDGE like the others.** AUTO sets the deck for the next window, lists the pilots on deck, gives each the nearest free catapult and says when to taxi. What HANDLER says by hand stays (`isByHand`, `insteadOf`, a pilot's
   `byHand`): a jet he put somewhere until the deck is set for something else, the deck as he set it until another window comes, a jet he called DOWN until its pilot is ready. HAND stops all of AUTO.
7. **A pilot's jet takes the place of one of the wing**: DCS puts the player on the lowest spot that is empty, and one jet of that type leaves the hangar, or a spare the deck, for it. Lost in the air, it is in the hangar again.
8. **READY is refused while a jet stands in the landing area** (`LANDING_AREA_FOUL`).
9. **The elevators go by the server's mod** (BAC), called once for each ride. Without the mod the jet is gone, and there again.
10. **FLIGHT DECK** (`crc-desktop/app/public/js/panels/ship/deck/`) is the approved mockup on this. A cold jet is dragged to a place and turned with the wheel; nothing moves before the server took it.

## Does this duplicate an existing system?

No (searched 2026-12-27 in crc-sync, crc-desktop, the SOT, weather and on `arrivals-path`). Nothing else places static objects. The queue for orders, the measured jets, the launch list, the windows, the words of the strips and the
ship panels' frame are used as they are. `arrivals-path` drives aircraft over a field's fixed network with a hook of its own; a moving deck is another map. If it can hold a jet on a deck one day, it replaces the sender of this ADR alone.
The outline and the paint of the deck are in crc-desktop, the places and zones come from the server with the topology: the first is a drawing, the second are facts.

## Ours, without a source

- A tow takes a minute and more by its way; two crews. Pilots appear 28 minutes before a launch.
- The launch layout keeps the landing area free of jets, as DCS's zones for taxiing players want it; a real ship parks there.
- BOTH leaves room for few jets on deck, so most go below, and AUTO does not bring them up again by itself.
- A respot for something else takes back what the one before ordered and has not begun (2.15.1). Before, a BOTH planned and cancelled within seconds sent the deck below all the same. What HANDLER lowered, and a broken jet, still go.
- The port places on the bow were moved as the starboard ones were in the trial, and not tried in DCS. The word for "take it off at once" is `AWAY`; the key reads OPEN.

## After the review

A fresh review (2026-12-27) found these; each has a test (`tests/ship-deck-review.test.mjs`).

- A pilot who quit in the landing area or on a catapult left a cold jet there, where no tow may go while it is in use; jets would have landed on it. Such a jet is below at once.
- AUTO took back HANDLER's words within a second, and sent a broken jet to taxi.
- An elevator stayed down in DCS when the link was lost during its ride. It is called up until DCS says yes.
- Jets waited for ever: one below turned away from its elevator, one beside another that goes below, a tow whose place was taken. A tow waits three minutes, then takes another place.
- An elevator with a spot the setup keeps for players carries nobody, down or up (the human, 2.15.1): a player could appear over the open shaft. In LAUNCH that leaves 1 and 3, both parked on: when some must go below, a respot sends those on one of them below too, and LOWER says `NO_ELEVATOR` when no elevator can come free.
- Cold jets were put on players when the wing began or an elevator came up.
- The deck turned back and forth during a launch. It is set for the recovery once.
- A pilot without a side number stood on a catapult that read CLEAR. A catapult the plan does not know stopped the clock of every Facility: now the file is refused.
- One object DCS refused kept all others waiting.

Left as they are: with `orders` turned off again the jets stored before stay on the panel until the mission restarts; a side number typed for a pilot that a cold jet has too leaves both; a changed type of a side number in the file is not seen
until the mission restarts; within 8 m of a place the wheel's turn is replaced by the place's heading.

## Amendment 2026-12-30 (live event)

- Handing the deck to AUTO releases what HANDLER held by hand (`deckJets` `release`, effect row 60). Under AUTO his later tows stay, as before. At the event AUTO moved one jet of a deck full of hand-placed ones.
- The landing area is what lies inside the painted foul lines, and nothing may cross one: a nose, a tail corner or a wingtip (wings folded) over it fouls, with no margin (human). Before it was the white edge lines, and LA read clear with a jet inside the foul lines. It costs deck room: with a launch and a recovery at once 7 jets stay on deck instead of 11, 5 with six pilots to land, and the rest goes below. DCS's first and seventh places after landing lie across the starboard line: a jet there fouls and is moved (human).
- A catapult's area ends at its painted foul lines (`catapultFoul`, 1 and 2). One without them (3 and 4) is as wide as the widest wingspan of the air wing, half of it (12.3 m) either side of its track (human). Nose, tail or wingtip over it is in it. Before, every catapult had one width, worked out of the flown types plus 0.5 m.
- A catapult does not open while something stands in its area (`CATAPULT_BLOCKED`), asked when it is opened only: pilots taxi into it afterwards.
- The RESPOT key is lit only when, for a recovery, the landing area is clear too.
