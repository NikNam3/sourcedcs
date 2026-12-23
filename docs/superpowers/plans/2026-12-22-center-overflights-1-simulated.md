# Center Overflights, Step 1: Simulated Flights

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** IFR flights cross the ten Centers on the scope, worked by a human Center or, with none, by an automatic one.
Silent, simulated only, and switched off as shipped.

**Architecture:** Two hubs that exist today, the flight store (strips) and the track store (targets). `src/traffic/` puts targets
in and reads strips; `src/automation/` reads strips and targets and types on strips. Neither knows the other.

**Tech Stack:** crc-sync: CommonJS, `node:test` (`.mjs`). A JSON data file and one follower field for the SOT's points.

**Spec:** `docs/superpowers/specs/2026-12-22-center-overflights-design.md`, §3, §4, §5, §7, §11 (steps 2 to 4 of §10 get
their own plans).

## Does this duplicate any existing or new system?

The spec's §9 has the search. What the plan adds:

| Piece | Verdict |
| --- | --- |
| Strip state | **None added.** No new fact, state or machine. Offered, agreed, sent, holding are read from the strip each tick; the duties table holds no state and does not check what is legal, the strips refuse. |
| Typing on a strip | One way in: `flight-runtime/commands.js`, taken out of `wire/handle.js`. The client's messages, the automatic Center and the new flights all call it. |
| What a strip tells the aircraft | `flight/cleared-path.js`, one reader. Today `probe-view.js` and the try-out's `pilot.js` each work it out; the simulated pilot and the automatic Center would have been a third and a fourth. |
| The next Center ahead | The search in `flight/receivers.js`, given a list of points: along the course as today, along the route for the automatic Center. Not a second search. |
| Who works a Position | `flight-runtime/who-works.js`, on `staffing.js` and `approach-cover.js`. `staffed()` keeps its meaning, "a human can answer". |
| `traffic/fly.js` | Moved out of the try-out's `pilot.js`, which then requires it. |
| `traffic/fleet.js` | Only what no strip knows: place, height, heading, speed, what it has flown over. Type and callsign are read from the strip. |
| Track fields `squawk`, `simulated` | Two fields in `tracks.js`. No second binding path: flights bind by code as today. |
| Long-range radars | A fifth field-radar kind through `radars.js`, not a second list. |
| Made-up points | Records of `points.published` with their own `source`, sent with the points plan's `import-points.ts`. |

## Wiring

| Part | Reads | Writes |
| --- | --- | --- |
| Aircraft (`traffic/fleet.js`) | strips | targets; `LEFT_AREA` on a strip |
| Automatic Center (`automation/index.js`) | strips, targets, who works | commands |
| New flights (`traffic/spawner.js`) | strips, targets, who works, points | commands; its first place to the fleet |

- Three tickers of their own, `traffic-fleet`, `automation`, `traffic-new`. None calls another; each works from what the hubs
  hold, so the order does not matter.
- `src/automation` and `src/traffic` never require each other (a test pins it). The spawner and the fleet are both traffic.
- One file, `app/traffic-wiring.js`, builds all three from the runtime `app.js` already has. No late binding, no callback
  passed through a third part.
- Nothing types on a strip from inside a store's change event, only from its own tick.
- Later steps join the same way: the DCS aircraft write targets, the voices listen to the strips' changes.

## Global Constraints

- "Top down beats automatic (human)." The automatic controller never types on a Position a human works or covers.
- "It keeps no memory of its own." Each decision comes from the world, the tracks and the clock.
- "It names no Position and no Facility" (`tests/no-position-ids.test.mjs`). Names live in `config/`.
- Nothing happens as shipped: `config/traffic.json` has `"flights": 0`.
- No real AIP data in the repo. Made-up names must not be real ones.
- The Centers' real outlines are not in the repo either (openAIP's data). Committed tests use invented Centers. Local checks
  read `/home/nklx/dev/personal/openaip-cache/fir-outlines-Syria.json`; its content is never committed.
- `src/traffic` and `src/automation` get their clock and random numbers injected.
- Files stay under about 300 lines, one job each. Tests with `nice -n 19`, only the named files; full suites once, in Task 7.
- Nothing is pushed, deployed or sent to a live SOT without the human's approval.
- Commit by path. Messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. A human signs on between two steps of a hold (offer withdrawn, hold not yet given): the automatic Center stops at once,
   and the strip is one a human can go on with (Task 4).
2. The human Center puts a flight on a heading and forgets it: it flies on, and ends at the outer edge with its strip (Task 5).
3. crc-sync restarts in the middle: flights go on where they were, and none is doubled (Task 5).
4. No mission, no SOT answer, or no published points: no flights, one log line, no errors (Task 6).
5. A random callsign is already a player's: another one is drawn, and the player's strip is untouched (Task 6).

---

### Task 1: One of each, before anything new

A tidy-up with no change in behaviour: the existing tests pass unedited.

**Files:**
- Create: `crc-sync/src/flight-runtime/commands.js`, `crc-sync/src/flight/cleared-path.js` (pure)
- Modify: `crc-sync/src/flight-runtime/wire/handle.js` (message to command, nothing else), `wire/index.js`,
  `crc-sync/src/flight-runtime/index.js` (builds the commands once, gives them to the wire and returns them),
  `crc-sync/src/flight/receivers.js`, `crc-sync/src/flight-runtime/probe-view.js`
- Test: `crc-sync/tests/flight-commands.test.mjs`, `crc-sync/tests/cleared-path.test.mjs`, one case in `flight-receivers.test.mjs`

**Interfaces:**
- `createCommands({ store, directory, planLink, codes, lookupsFor, clock, feed })` with `enter`, `answer`, `undo`, `create`,
  `end`, `bind`, `view`, each `({ hat, sessionHats, … }) => { ok: true, itemId } | { ok: false, refusal }`; `create` also gives
  `flightId`
- `assignedAltFt(facts): number|null`; `routeLeft(route, at, pointOf): string[]`: the fixes still ahead, from the place alone (**wrong, replaced after the first test run**: ADR 0194 point 5, `flownOn`). The
  nearest leg's far end is next; a fix within 1.5 NM counts as passed; airways and unknown names are left out
- `clearedPath(facts, at, pointOf): { headingMag: number|null, fixes: string[], hold: object|null, altFt, kt }`
- `nextOwners(points, fromFacility, areas): { to, facilityId }[]`, exported; `crossFacilityRoutes` gives it the points along the course

- [ ] **Step 1: Failing tests**

```js
test('a command makes the same history item as the same text over the wire, and the clients get its delta');
test('a hand-made IFR flight gets a code, and gives it back when refused');
test('routeLeft: before the first fix, on a leg, at a turn, after a heading off the route, after the last fix');
test('clearedPath in ROUTE, DIRECT, VECTORED and HOLDING');
test('nextOwners along a bent route names the Center on the route, not the one straight ahead');
```

- [ ] **Step 2:** `cd crc-sync && nice -n 19 node --test` on the three files. Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4:** Run them with every `flight-*` and `probe*` test. Expected: PASS, no old test edited.
- [ ] **Step 5:** Commit: `refactor(crc-sync): one way to type on a strip, one reader of what it says`.

### Task 2: Long-range radars for the Centers

**Files:**
- Modify: `crc-sync/config/sensor-specs.json`, `crc-sync/src/radars.js`, `crc-sync/src/facility/schema-kept.js`,
  `crc-sync/src/facility/directory.js`, `crc-sync/src/app/radar-picture.js`, the ten Center files in `crc-sync/config/`
- Test: `crc-sync/tests/enroute-radars.test.mjs`

**Interfaces:**
- Facility file, optional: `"radarSites": [{ "id": "LTAA-1", "name": "ANKARA NORTH", "lat": 40.1, "lon": 33.0, "elevM": 1200 }]`
- `directory.radarSites(): { facilityId, id, name, lat, lon, elevM }[]`; `buildRadars({ …, sites = [] })`
- Radar kind `enroute`; `fieldRadar.enroute = { rangeNm: 250, sweepMs: 12000, heightM: 20 }`; selector `{ "kind": "enroute" }`
  matches the sites of the Position's own Facility

- [ ] **Step 1: Failing tests**

```js
test('a Center sees a target 200 NM from its site, outside the map');     // terrain unknown there counts as clear
test('it does not see one 260 NM away, nor a ground vehicle');
test('the selector matches the own Facility\'s sites only');
test('a site with a wrong latitude, a double id or an unknown key stops start-up, naming the file');
test('every shipped Center file has 1 to 3 sites');
```

- [ ] **Step 2:** `cd crc-sync && nice -n 19 node --test tests/enroute-radars.test.mjs`. Expected: FAIL.
- [ ] **Step 3: Implement.** Caps as the approach radar's, with SSR and height; it sees no ships and nothing on the ground. The Centers
  keep their `approach` selector. Sites are approximate places. Check them locally
  against the real outlines (see Global Constraints): at FL300 a Center's sites reach its whole area, sampled every 0.25 degrees.
- [ ] **Step 4:** Run it again with the existing `radars`, `coverage`, `facility` and `position-coverage` test files. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(crc-sync): long-range radars for the Centers`.

### Task 3: A simulated aircraft on the scope

**Files:**
- Create: `crc-sync/src/traffic/fly.js` (pure), `crc-sync/src/traffic/as-track.js` (aircraft to track)
- Modify: `crc-sync/src/tracks.js` (keeps `squawk`), `crc-sync/src/surveillance/transponder.js`,
  `crc-desktop/e2e/tools/try-out/pilot.js` (requires `fly.js` and `cleared-path.js`; keeps taxi, takeoff, approach)
- Test: `crc-sync/tests/traffic-fly.test.mjs`, `crc-sync/tests/traffic-as-track.test.mjs`, the existing
  `crc-desktop/tests/try-out-pilot.test.js`

**Interfaces:**
- An aircraft: `{ id, flightId, cruiseKt, lat, lon, levelFt, hdg, kt }`; `hdg` true, `levelFt` as its altimeter shows it
- `step(ac, path, { pointOf(name), magVarAt(lat, lon) }, dtS): ac`, a new object; `path` is `clearedPath`'s answer
- `asTrack(ac, { callsign, type, code, convergenceAt, altMFor }): unitData` for `trackStore.update`, id `sim:<ac.id>`, category 1, neutral,
  `player: null`, `squawk: code`, `simulated: true` (the track view passes it on); `altMFor(levelFt, pressureAltFt): number|null`

- [ ] **Step 1: Failing tests**

```js
test('flies its route in order, and direct when told direct');
test('an assigned heading is magnetic');
test('climbs and slows no faster than 2000 ft/min and 4 kt/s, turns 3 deg/s');
test('holds at the fix: after 30 minutes it is still within 15 NM of it');       // inbound course, right turns, L: left turns
test('leaves the hold when cleared onward');
test('no way onward: keeps its heading');
test('a 900 NM leg ends within 1 NM of the fix');                                // great circle, not flat earth
test('the scope shows FL350 for a flight at FL350 in non-standard weather');      // pressureAltFt(altMFor(35000)) within 50 ft
test('a track with a squawk answers that code, null before it has one; other AI keep theirs');
```

- [ ] **Step 2:** Run both files. Expected: FAIL.
- [ ] **Step 3: Implement.** `altMFor` searches `pressureAltFt`'s inverse by halving the interval. Everything true in `fly.js`; `as-track.js`
  turns course and heading into grid with the convergence.
- [ ] **Step 4:** Run both, the transponder and track tests, and `try-out-pilot.test.js`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(crc-sync): simulated aircraft fly what their strip says`.

### Task 4: The Center's duties

**Files:**
- Create: `crc-sync/src/flight-runtime/who-works.js`, `crc-sync/src/automation/center-duties.js` (pure),
  `crc-sync/src/automation/way-ahead.js` (pure: Task 1's `routeLeft` and `nextOwners` put together, with the last fix before the
  boundary and the time to it), `crc-sync/src/automation/index.js` (the ticker)
- Test: `crc-sync/tests/who-works.test.mjs`, `crc-sync/tests/automation-center.test.mjs`, `crc-sync/tests/automation-way-ahead.test.mjs`

**Interfaces:**
- `createWhoWorks({ staffed, coverOf, roleOf, startGraceOver })`: `(pos) => 'HUMAN' | 'AUTOMATIC' | 'NOBODY'`. The automatic roles are one
  list in this file, today `ROLES.CTR`. The grace after a restart is `release-revert.js`'s `graceOver`; a lost connection
  already counts as staffed for its grace
- `wayAhead({ track, fixes, pointOf, areas, fromFacility }): { next: string|null, boundaryNm, lastFix, minutesToLastFix }`
- `centerDuty({ pos, flight, requests, track, way, now }): { enter: text } | { answer, requestId } | null`: the first duty that is due
- `createAutomation({ whoWorks, commands, lookupsFor, store, pointOf, areas, clock, log }): { tick() }`: at most one act per flight and
  tick, only on flights whose track is `simulated`. A role in the automatic list with no duties stops start-up

The duties hold no state: every condition is a reading of the strip, its requests and the track. First match wins (`P` = the acting Center, `N` = `way.next`):

| # | When | Act |
| --- | --- | --- |
| 1 | an open control offer to P | answer `grant` |
| 2 | frequency SENT to P | `CI` |
| 3 | agreed to N, holding or on a heading | `VIA <rest of the route> CW N` |
| 4 | agreed to N, not yet sent | `N` (contact) |
| 5 | P holds it; offer open; not holding; 5 min or less to the last fix | withdraw the offer |
| 6 | P holds it; no offer open; not holding; 5 min or less to the last fix | `H <last fix> <side> 10NM EFC <now + 15 min>` |
| 7 | holding; 5 min or less to the EFC; offer open | withdraw the offer |
| 8 | holding; 5 min or less to the EFC; no offer open | `H …` again, EFC 15 min later |
| 9 | N is a route the strips offer now, no offer open, none refused since the last hold | `HO N` |
| 10 | no N ahead, holding or on a heading | `VIA <rest of the route>` |

- [ ] **Step 1: Failing tests** on a real flight store with two Centers, tracks from Task 3 and a clock the test moves. Each lists the
  acts in order:

```js
test('who works: signed on, covered, a lost connection in its grace, or an empty approach under a human Center: HUMAN');
test('who works: nobody there and an automatic role: AUTOMATIC, but not before the grace after a restart; other roles: NOBODY');
test('accepted at once: HO, contact, CI at the next Center, and it holds control');
test('no answer: withdraw, hold at the last fix, HO again; accepted: VIA … CW, contact');
test('UNABLE: hold, and no new offer until 5 minutes before the EFC');
test('accepted with restrictions: contact');
test('never a path change while an offer is open');                 // no RECEIVER_APPROVAL_NEEDED in any run
test('a human signs on after each single act: no further act, and every act a human could type is still taken');
test('a human signs off with a flight on a heading at FL310: VIA the rest of its route, still FL310');
test('an offer goes to the next Center on the route, not to one the nose points at in a turn');
test('a player\'s flight offered to an automatic Center: no act');
test('a refused act is logged once per flight and code, and tried again');
```

- [ ] **Step 2:** Run the three. Expected: FAIL.
- [ ] **Step 3: Implement.** If a flight-world rule makes a row impossible as written, keep the spec's order of events and note it in
  the report. A flight with no `lastFix` on P's side holds at its present position's next fix.
- [ ] **Step 4:** Run the three, plus `tests/no-position-ids.test.mjs`. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(crc-sync): an automatic Center works the traffic`.

### Task 5: The fleet

**Files:**
- Create: `crc-sync/src/traffic/fleet.js`, `crc-sync/src/traffic/fleet-file.js` (`state/traffic-flights.json`),
  `crc-sync/src/traffic/edge.js` (pure: inside the Centers' airspace or not)
- Modify: `crc-sync/src/flight/engine/end.js` (world reason `LEFT_AREA`), `crc-sync/src/state-paths.js` or where the other state
  files are named
- Test: `crc-sync/tests/traffic-fleet.test.mjs`

**Interfaces:**
- `createFleet({ store, trackStore, file, clock, geometry, log }): { add(ac), tick() }`. It clears itself on the store's `onReset`
- `insideCenters(point): boolean`, true when a Position of role CTR owns the airspace there

- [ ] **Step 1: Failing tests**

```js
test('each tick moves every aircraft by the mission time passed, 5 s at most, never backwards');
test('a flight binds to its own strip by its code');
test('past the outer edge the target goes and the strip ends LEFT_AREA, also under a human');
test('a flight on a forgotten heading ends there too');
test('a strip that ended takes its aircraft with it: read from the strips each tick, no message needed');
test('a restart: same places, same strips, no second aircraft');
test('a DCS mission load keeps them; a mission reset clears them');
test('a file it cannot read stops start-up, naming it');
```

- [ ] **Step 2:** Run it. Expected: FAIL.
- [ ] **Step 3: Implement.** `LEFT_AREA` goes through `createWorldApplier`, as the ATIS does. The file is written once every 5 s and at stop, through the store's `atomic-write.js`; its shape check is
  `persisted-shape.js`'s. A new aircraft counts as inside until it has been inside once, 5 minutes at most.
- [ ] **Step 4:** Run it with the flight-store and `end` tests. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(crc-sync): the traffic's aircraft, kept over a restart`.

### Task 6: New flights, and everything connected

**Files:**
- Create: `crc-sync/config/traffic.json`, `crc-sync/src/traffic/{settings,draw-route,draw-flight,spawner}.js`,
  `crc-sync/src/app/traffic-wiring.js`, `sot/tools/points/made-up.json`
- Modify: `crc-sync/src/points/published-points.js` (keeps `entry` and `exit` too; the frame does not carry them),
  `crc-sync/src/app.js`, `crc-sync/src/app/tickers.js`
- Test: `crc-sync/tests/traffic-draw.test.mjs`, `crc-sync/tests/traffic-app.test.mjs`, `crc-sync/tests/traffic-wiring.test.mjs`, one case in `sot/tests/import-points.test.ts`

**Interfaces:**
- `config/traffic.json`, layered by `state/traffic.json` as other tuning files:
  `{ "flights": 0, "inside": "ANKARA", "militaryShare": 0.2, "airlines": [...], "civilTypes": [...], "militaryTypes": [...],
  "militaryCallsigns": [...] }`, a type being `{ "type", "cruiseKt", "minFl", "maxFl" }`
- `drawRoute({ random, points, ownersAt, through }): { start, startHdg, fixes: string[], level } | null`
- `drawFlight({ random, settings, route, taken(callsign) }): { callsign, type, military, cruiseKt, level }`

**The route** (tried up to 200 times, else null): an `entry` point and an `exit` point of the `inside` Center's airspace, 150 NM or
more apart, whose level rules agree; up to three fixes between them that lie within 30 degrees of the way; a made-up fix before and
after, each turn under 60 degrees. It crosses two or more Centers. The start is where the first leg, lengthened backwards, leaves
the Centers' airspace. Levels: the points' ODD or EVEN rule; within the types' limits.

- [ ] **Step 1: Failing tests**

```js
test('1000 drawn routes each cross two Centers, enter and leave where the rules allow, on the right levels');
test('no entry point, or no made-up point: null');
test('about one in five is military; a callsign in use is never drawn');
test('a flight appears only in an automatic Center, never within 15 NM of another at its level');
test('none starts whose route leads into a Center that flights hold for');
test('made-up points: names of five letters, source MADE-UP, every record passes the SOT\'s check');
// traffic-wiring
test('automation and traffic never require each other; both write strips through commands only, but for the fleet\'s LEFT_AREA');
// traffic-app: createApp with a fake SOT and invented points, clock moved by hand
test('as shipped: no flight, no track, no strip');
test('with flights 6: after 40 minutes 5 to 7 inside, every strip held by a Center');
test('no mission, no SOT, no points: none, and one log line');
test('24 hours in fast motion, humans signing on and off at random');
//   no strip older than its flight, no flight unseen by its strip, no act on a human's Position, 4 to 8 inside in 95 % of the minutes
```

- [ ] **Step 2:** Run the three. Expected: FAIL.
- [ ] **Step 3: Implement.** The three tickers of "Wiring", 1 Hz each. The spawner makes at most one flight every 60 s of
  mission time, by `commands.create`, `C VIA …`, `C <last fix>` and the level; if one of these is refused, it drops the strip and
  logs. Two local checks before committing: no made-up name is
  one of the real 620, and with the real outlines every Center but the inside one holds two or more made-up points, and 1000
  routes can be drawn from the real points.
- [ ] **Step 4:** Run the three with `tests/app-boot.test.mjs` and the ticker tests. The 24 h test must take under 60 s. Expected: PASS.
- [ ] **Step 5:** Commit: `feat(crc-sync): IFR overflights cross the Centers`.

### Task 7: Papers and the whole check

**Files:**
- Create: `docs/adr/0194-an-automatic-controller-types-on-strips-and-traffic-is-simulated-by-crc-sync.md` (check that the
  number is free on every branch)
- Modify: `CLAUDE.md`, `infra/RUNBOOK.md` ("The traffic": the setting, the made-up points, `radarSites` in facility copies under
  `state/`), `docs/wip/TRAFFIC-BRAINSTORM.md` (what is now decided)

- [ ] **Step 1:** Write them.
- [ ] **Step 2:** Run the three full unit suites side by side. Expected: all pass.
- [ ] **Step 3:** Try it on a local stack without DCS (the try-out): `flights: 6`, watch Ankara from sign-on over a handoff to sign-off.
- [ ] **Step 4:** One review of the branch against the spec and the Review Focus. Fix, and run the affected files again.
- [ ] **Step 5:** Commit: `docs: center overflights, step 1`. Then stop: pushing and releasing are the human's to approve.
