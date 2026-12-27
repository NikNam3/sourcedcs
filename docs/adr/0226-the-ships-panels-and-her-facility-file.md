# ADR 0226: The ship's panels, and her Facility file

Date: 2026-12-27 · Status: accepted (branch `carrier-facsfac`) · Design `docs/superpowers/specs/2026-12-24-carrier-facsfac-design.md` §7 and §9 step 8; the approved mockups; plan
`docs/superpowers/plans/2026-12-27-carrier-8-panels.md`; builds on ADR 0178 (the server decides), 0199 (maps are panels), 0219 to 0225. **Amends** 0177 (H204: the carrier is on again,
tactical stays off) and [0222](0222-facsfac-nicosias-sectors-and-a-ships-own-area.md) point 1.

## Decision

1. **The ship's Positions are one Facility, `CARRIER`, and FACSFAC is another** (`crc-sync/config/efsp-facility-{carrier,facsfac}.json`; amended by the human, 2026-12-27: they were one). Neither covers
   the other. With FACSFAC closed, jets go out with due regard (`DUE`); with nobody aboard, FACSFAC works the air over the ship. STRIKE, and Red Crown when it comes, are the ship's. Cover goes from the top down: each empty Position to the nearest one above it, never to one below.
2. **It ships doing nothing to DCS**: `steering.orders` and `tanker.orders` are false. A copy in the state directory turns them on.
3. **A panel shows what the server sends and sends words.** Every key sends a line of `docs/strip-commands.md` on the flight wire, as the strips do. Whether a key works is the server's option for one of
   this session's Positions. No panel holds a rule, a Position or a role.
4. **What is measured comes as one frame, `ship-picture`,** once a second, to sessions with a Position at the ship and to nobody else: her place and motion, the wind, the jets as her own radars could see
   them, what the planner orders and what the system proposes. Everything decided (windows, Cases, catapults, launches, recoveries) comes as flight records do.
5. **Every ship panel is made by one frame** (`crc-desktop/app/public/js/panels/ship/ship-panel.js`): slots drawn only when they change, the focus kept, a refusal at the foot. A new panel is a folder with a
   pure model, a view and what its keys send. With two ships a panel asks which.
6. **Pictures are black in every theme**, the boards look like the Navy's ISIS, and readings stand apart from keys.
7. **An aircraft on a ship's deck is no radar contact** (`crc-sync/src/geo.js` `isOnDeck`), as one on an airfield is none for an approach radar. A radar that sees the ground still has it.
8. **An aircraft without a side number is called by its callsign in short** (PYTHON21: PY21). DCS does not send side numbers.
9. **The bridge's radar has no labels** and shows strangers as echoes only, as a ship's surface radar does.

## Does this duplicate an existing system?

No second one is left (searched 2026-12-27). The strips' store, wire, words, popup and refusal words are used as they are; the maps' projection, dock, themes and terrain grid too. The ship's radars
are not map panels of ADR 0199: they stand still around a moving ship, with her scale and no basemap. What they show of a contact is what the maps get. The old carrier panels were cut in stage 2.

## Ours, without a source

- When a value is marked: a jet under 3,000 lb, a gap under 3, 2 and 1.5 NM, a stranger coming within 2 NM of her in 30 minutes, 1° high, 0.5° low and 1° off the line on FINAL.
- Proposed approach times: the lowest first, a minute apart, at 250 kt from the fix.
- The escorts' unit names in the mission are `CVN-72 CG1`, `CVN-72 DDG1` and so on; the file names them.
- No rudder and no side of a turn at the helm: nobody can order DCS those.

## Amendment 2026-12-27: one press for each step of the launch

- **The next step is the server's to say.** `proposed.next` of the ship's picture names, for each jet on its way out, the word that comes next and the record it is for
  (`flight/suggest/ship-next.js`): KILO, ON TOP of one in cloud that has its level, then the one Position whose airspace is ahead, or `DUE` when nobody works there. Each is tried on the
  engine first, so none is shown that would be refused. Where two Positions could take the jet, none is proposed. DEPARTURE draws it dotted and sends it with one press; once offered it
  is no key any more, until they have the flight.
- **LAUNCH of PRIFLY sends `LCH` to each catapult in `canLaunch`**, those the catapult's own rule lets launch now. It is lit when none is left and some launch. Lit it takes no press: pressing a lit key to
  switch off is not what one expects, and securing all at once has no use, because the end of the window does it. One catapult is secured by its own key.
- UP on STATUS BOARD sends `UP`; the tick is the state `UP_AND_READY`, never the press.
- No new word and no new message.

## Amendment 2026-12-27: the recovery is pressed, not typed

Nobody at a Position of the ship has to type a command or open STRIPS (the human). Design: `docs/superpowers/specs/2026-12-27-recovery-clicks-design.md`.

- The next step of a jet that comes back is proposed by crc-sync (`src/flight/suggest/ship-next-in.js`, the same shape as the launch's) and stands dotted in its cell of MARSHAL. Its place is the lowest free one
  (`src/flight/ship/marshal-stack.js`), its approach A or B by turns.
- An offered jet is still taken by its receiver, with one press (`panels/ship/hand-over.js`). The press that says it has called sends `CI` and its check-in.
- crc-sync prepares the landing area for a recovery (`src/flight/ship/due.js`): the ship steady, nothing in it, no launch in the same window. PRIFLY can still do it.
- `crc-desktop/tests/ship-recovery-clicks.test.mjs` fails when a word of the ship's grammar has no place in a panel.
