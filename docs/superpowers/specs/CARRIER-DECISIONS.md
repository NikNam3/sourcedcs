# Carrier: what was decided without the human (night of 2026-12-27)

Each can be changed; most are one number, one word or one line. What is costly to change is marked **costly**. "Not done" lists what the reviews found and was left.

## The facility file and FACSFAC

- FACSFAC and the carrier are one Facility file. **Costly**: two files need cover between Facilities, which does not exist.
- The escorts' unit names in the mission (`CVN-72 CG1`, …) are made up.
- Nicosia's new sectors are not shipped: their file goes in with the SOT's outline import. Without FACSFAC's imported areas FACSFAC has no airspace and the ship no sea.
- FACSFAC covering BRIDGE sees no strange ships on the bridge radar. Jets on a deck are not radar contacts.
- All ship Positions may file. A ship's strip made by hand starts airborne. MARSHAL lists airborne flights before they check in.
- FACSFAC and STRIKE frequencies made up (the human said so). Nicosia's from AIP quotes: CTR 126.305, W 125.505, WL 131.005, S1 124.205, S2 128.08. **To check in ENR 2.1: S1, S2, WL.**

## Steering (step 4)

- A course by hand ends when BRIDGE is empty for 5 minutes (1 minute at the edge or with no way). The least speed by hand is 5 kt, the most 30. The escorts' axis stays while she is steered by hand.
- HELM and FORMATION show true courses, BRC and AIR PLAN magnetic.
- She is ordered only when alone in her DCS group. If crc-sync stops, she sails on for up to 2 hours.
- Stations are 1 to 10 NM out and 1 NM apart, except the plane guard. Excluded areas are cut out of her sea at any altitude.
- A launch-only leg gives no final bearing. A jet holds her on a leg, not on the way to it. After HELM she returns to the plan unless a jet is coming down.
- A damaged `state/ship-routes.json` is ignored with a warning.

## The recovery tanker (step 7)

- Launched in the last launch before its recovery; none: no tanker, and the board says so. On deck 30 minutes before, engines off, started when a catapult launches.
- 2,500 ft usually, the strip's altitude wins. SENT puts it on the racetrack; after a hawk it goes straight on for 10 NM, then the racetrack.
- Home at 4,000 lb, or with nobody waiting at 10 minutes left, or at 20 when somebody has landed and nobody is up. What it can give is its fuel less 4,000 lb less what it burns until the recovery ends (3,360 lb/h).
- One tanker hawks one jet. One that has flown is not replaced for the same recovery. No order while a jet is on the hose. It refuses headings and speeds.
- A jet's fuel is typed by controllers, never read from DCS. It speaks only when a human works DEPARTURE. TACAN name of at most 4 letters, UHF 225 to 399.975.
- It is taken off the deck 3 minutes after landing and is not used twice.

## The panels (step 8)

- They open only when asked, as tabs right of the map, only for a session with a ship. Their colours are the real equipment's in every theme.
- HELM: no rudder keys or gauge; several presses within 0.7 s go as one order. FORMATION says FOX CORPEN where the mockup said BRC. SAVE is off while stations are unsent.
- AIR PLAN: ADD EVENT puts the launch 90 minutes after the last one and the recovery 110 after its launch; an ASAP key BOTH; nothing more than 11.5 h ahead; a time more than an hour past is refused.
- PRIFLY has CATAPULTS keys; the green beacon is the landing area READY.
- STATUS BOARD: CALLSIGN instead of PILOT, FUEL instead of ST/TM; jets that are back stay 90 minutes (lost at a restart); low fuel under 3,000 lb.
- MARSHAL: no column M or CV number, a RAD key, APP A/B instead of button numbers. Approach times proposed lowest first, a minute apart, 250 kt from the fix, after Delta later. DIVERT sits on Marshal's radar. Four digits mean the nearest such time.
- DEPARTURE: one radial for all; levels FL220 down to FL190 for POPEYE; TANKERS shows DOES instead of TIME; COMMENTS are the strips' remarks.
- FINAL: the approach by its A/B key; a jet with none shows in both. High 1°, low 0.5°, azimuth 1° are red between 0.75 and 8 NM.
- Radars: bridge bearings true, air radars with a magnetic scale; land from DCS terrain; danger is a stranger under 2 NM within 30 minutes; gaps tight below 3, 2 and 1.5 NM unless 1,000 (or 800) ft apart; no echo from submarines.
- A visitor without a side number is written PY21 after its callsign.

## The deck (step 6)

- With `orders: false`, as shipped, there are no cold jets and AUTO does nothing. Pilots are planned by hand.
- FLIGHT DECK has keys the mockup did not: AUTO/HAND, RESPOT BOTH. The catapult key also puts a pilot on the list.
- DCS is changed at most every 5 seconds. A tow is not seen: the jet is gone, then stands there. Without the elevator mod jets are only gone and there again.
- The launch layout keeps the landing area empty, as DCS's own guide wants it; a real ship parks there.
- RESPOT BOTH leaves four places, so about nine jets go below and AUTO does not bring them up again.
- A player's jet takes one of the wing. One lost in the air is in the hangar again. Nobody who has landed is listed again by himself.
- AUTO gives the nearest free catapult and says TAXI when the launch is open, or 5 minutes before to one who is up and ready.
- A blocked catapult is yellow; LAUNCHING is not refused.
- AUTO leaves what HANDLER said by hand until the plan wants something else. A pilot taken off the list stays off until HANDLER lists him.
- A tow waits 3 minutes for its place, then takes another.
- Places on the port bow are moved like the starboard ones and not tried in DCS. S-3B and SH-60B as display objects are not tried either.

## Not done

- Deck: with `orders` off again the stored jets stay on the panel until the mission restarts; a side number typed twice; a changed type in the file; the wheel's turn near a place; a listener left behind each time FLIGHT DECK is closed.
- Panels: PRIFLY without BRIDGE has keys the server refuses (CHG, WIN, DELTA in Case II and III); HELM can throw an error when TRACK CONTROL comes on within 0.7 s of a key; AIR PLAN leaves a key listener behind at sign-off; no way back to the question "which ship"; SOUR cannot be taken back.
- Records: a stranger that joined on deck loses its place on the list with AGAIN; a player who crashes within 30 s of a pass counts as landed; due regard back within 12 NM is left; a ship without `orders` is planned anew whenever she is off her route; a lone FACSFAC hands a flight entering the ship's area to himself and back; saved dev worlds from before do not load.
- Not looked at: two ships at once on a real server, the window under load, two crc-syncs on one DCS (never do that with `orders`).
