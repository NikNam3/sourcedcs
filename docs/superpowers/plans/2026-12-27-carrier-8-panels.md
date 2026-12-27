# Carrier step 8: the ship's panels

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. The human chose: one session writes and builds it, one fresh review at the end, one fix pass.

**Goal:** every ship's Position works from the panels the human approved, on the backend that exists. Not in it: FLIGHT DECK (comes with step 6).

**Architecture:** the server decides, the client draws (H197). Nothing in a panel knows a rule: a button sends the same typed words the strips send (`sendTyped`), a refusal is said where it was pressed, and nothing shows before the server took it. What changes each second (where she is, the wind over her deck, her escorts, the jets around her) comes in one new frame, `ship-picture`, made like `par-picture`. Everything else is already in the flight frames: her place, her catapults, her aircraft.

**Spec:** the mockup `docs/superpowers/specs/2026-12-24-ship-panel-mockup/` (looks and words, binding), design §8a (duties), the state page.

## Global constraints

- No explanation text in a panel, tooltips only; short Navy words; grey unless a problem; readings apart from controls; the pictures black in every theme.
- No Position id, role or rule in `crc-desktop/app/public/js/**`. No `window.*`, no import cycle. Files under 300 lines.
- Unknown is a dash, never a guess. Degrees as the backend gives them: courses true on HELM, FORMATION and RADAR, bearings told to pilots (BRC, FB, marshal and departure radial) magnetic.
- A panel that is open for a Position without a ship is empty.

## Does this duplicate an existing system?

Searched 2026-12-27 in crc-sync and crc-desktop.

| New | What exists | Decision |
|---|---|---|
| `ship-picture` | `par-picture` (`src/par/wire.js`), `airport-state` | A frame of its own: another subject, another rate. Same shape and delivery as the PAR's |
| sending an order | `sendTyped`, `strip-actions.js`, `refusal-words.js` | Used as they are |
| popups | `panels/flight/popup.js` | Used; the mockup's own popup is not taken over |
| several panels of a kind | `station-panels.js`, `dock-copies.js` | Used for FINAL and the ship radars |
| FINAL's picture | `panels/par/` | Another picture (log range, needles, deck lights), so a view of its own; the pure maths it can share is imported |
| ship radars | the maps (`maps/`) | A map cannot turn or centre on a moving ship and has no raw radar picture. A view of its own on the same contacts (`picture.js`); no second store of tracks |
| MAP FACSFAC | the Center's map | The Center's map; only what the label says of a jet at the ship is new |
| fonts | `app/public/fonts` (map glyphs) | The boards need the mockup's face; added beside them if its licence allows, else the nearest free one |

## Files

Server: `src/flight-runtime/ships/picture.js` (what one session is shown each second), `src/app/ship-picture-wiring.js` (ticker, delivery), `wire/ship-view.js` + `ships/steering/index.js` (`track`: her planned way as turns), `tools/wire-surface.js`.
Client, in `panels/ship/`: `ship-store.js` (leaf), `ship-messages.js`, `ship-reads.js` (which ship, her facts, her windows; pure), `ship-orders.js` (send words, say refusals), `parts.js` (keys, readings, SVG), then one folder for each: `helm/`, `airplan/`, `formation/`, `prifly/`, `board/`, `racetrack/`, `marshal/`, `departure/`, `final/`, `radar/`. CSS: `css/ship-bridge.css`, `ship-tower.css`, `ship-boards.css`, `ship-radar.css`.

## Tasks

- [ ] **1. The frame and the client's ground.** `ship-picture` `{ version, type, ships: [{ id, at, motion, wind, overDeck, qnhInHg, escorts, jets }] }` to a session with a hat at her, once a second; `steering.track`; store, reads, orders, parts; the dock's entries and the Panels list, shown only when the session has a ship. Tests: a session without a ship gets none; unknown values are null; the store forgets on a reconnect.
- [ ] **2. HELM and AIR PLAN.** Every key of the mockup sends its words; what the server cannot do yet (rudder, side of a turn) is left out, not drawn dead.
- [ ] **3. FORMATION.** The board, stations by drag or typed, guard, saved formations.
- [ ] **4. PRIFLY, STATUS BOARD, RACETRACK.**
- [ ] **5. MARSHAL and DEPARTURE**, with TANKERS and RECEIVERS.
- [ ] **6. FINAL.**
- [ ] **7. The radars:** RADAR of the bridge, MAP MARSHAL, MAP APPROACH, MAP DEPARTURE.
- [ ] **8. MAP FACSFAC:** the ship, her area, and what a jet at her is doing in its label.
- [ ] **9. The shipped facility file,** `efsp-facility-carrier.json` with `orders: false` everywhere, FACSFAC in it, frequencies in the SOT named; wire number recorded; try-out with a ship; ADR 0226; both suites; the panels' Playwright walk; one review; one fix pass.

Each panel is tested against a made picture (`tests/helpers/ship-picture.mjs`): what it shows, that each key sends the right words, that a refusal is said, that nothing changes before the answer. After each task a screenshot beside the mockup's.

## Review focus

1. No wind, no plan, no route, a lost ship, a ship without `steering` or `tanker`.
2. A press while an answer is under way; a refusal; a value changed by somebody else while it is typed.
3. Midnight, and a mission clock that jumps.
4. Someone without a ship, and today's facilities: nothing new to see, nothing sent.
5. Twenty jets and ten ships at one frame a second: no flicker, no lost focus, no scroll jump.
