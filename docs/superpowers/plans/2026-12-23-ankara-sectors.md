# Ankara's Real Sectors Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task (the human wants no
> subagents unless asked). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Ankara Center becomes 48 sector Positions; one controller works any connected group of them and can give parts away; every sign-on
happens on one map.

**Architecture:** A combination is one controller holding several Positions; nothing new is stored. The existing handoff path is reused, only
the search for the next receiver learns "not mine" instead of "not my Facility". Sectors, neighbours and the Facility file come out of the outline tool.

**Tech Stack:** Python (shapely, pyproj) for the outlines; crc-sync CommonJS, `node:test`; crc-desktop ES modules, MapLibre, Playwright.

**Spec:** `docs/superpowers/specs/2026-12-23-ankara-sectors-design.md`; mockup beside it.

## Global Constraints

- Position ids `S<number><layer>`, layer `L`, `M` or `U`. No Position or Facility id in `crc-sync/src/**` or `crc-desktop/app/public/js/**` (`no-position-ids`).
- `src/flight/**` stays pure (`flight-purity`). Files under about 300 lines, one job each.
- Neighbours: 5 NM of shared border or more and overlapping heights, or layers of one sector on top of each other.
- Incirlik's behaviour does not change: its existing tests pass unedited.
- The sign-on map is black, white and grey, has no explaining text, names no Facility in code, and holds no rule about who may combine: it asks the server.
- Run only the named test files, `nice -n 19`, independent ones side by side. Both unit suites and Playwright once, in Task 13.
- Commits only after the human's go; trailer as in the repo. Nothing on the server without the human.

## Review Focus

1. The controller of a combination loses the connection for 10 s: they come back to the same sectors and flights, nothing was sent anywhere (Task 6).
2. Two controllers take the same free sector at once: one is Primary, the other Observer, and neither loses their other sectors (Task 9).
3. Giving a sector while a handoff into it is open: the offer stays open and the new holder sees it (Task 9).
4. A flight level exactly on a dividing level, or climbing and descending over it: no handoff back and forth (Task 5).
5. CRC starts with no mission or the SOT away: every Position can still be found and signed on (Task 11).

## Files

| File | Job | Task |
|---|---|---|
| `crc-sync/src/facility/schema-combines.js` (new) | Checks `combinesWith`, `planPickup` | 1 |
| `crc-sync/src/positions/connected.js` (new) | Connected or not; what is cut off | 2 |
| `tools/fir_outlines/{sectors,facility_file}.py` (new), `spec.py`, `build.py`, `records.py` | Areas, neighbours, Ankara's file | 3 |
| `crc-sync/src/airspace/geometry/jurisdiction.js` | Box check | 4 |
| `crc-sync/src/flight/{receivers,height-ahead}.js`, `flight-runtime/lookups.js` | Next receiver | 5 |
| `crc-sync/src/flight-runtime/own-sectors.js` (new) | Strips inside a combination, frequencies after it | 6 |
| `crc-sync/src/automation/{index,way-ahead}.js`, `traffic/{stretches,draw-route,room,spawner}.js` | Sectors for the automatic Center and the traffic | 7, 8 |
| `crc-sync/src/positions/{positions-wire,position-ask}.js` | Neighbour rule; ASK, GIVE, KEEP | 9 |
| `crc-desktop/app/public/js/panels/sign-on/{model,map,column,ask,start}.js` (new) | Sign-on map | 10, 11 |
| `crc-desktop/app/public/js/radio/radio-panel.js`, `atc-relation.js` | Folded rows, scope letters | 12 |

---

### Task 1: The Facility file knows neighbours and its plan pickup

**Files:** Create `crc-sync/src/facility/schema-combines.js`. Modify `schema.js`, `schema-kept.js` (letters), `checks.js` (`pickupTargets`), `directory.js`,
`wire-topology.js`, `flight-runtime/plans/routing.js` (`pickupTarget`). Test `facility-schema`, `facility-directory`, `flight-plans-post`.

**Interfaces, produces:**
- File keys, optional: `combinesWith: { <Position>: [<Position>, …] }`, `planPickup: <Position>`.
- `checkCombines(config) → string | null`; `directory.combinesWith(facilityId) → object | null`; `directory.planPickupOf(facilityId) → string | null`.
- `facilityTopology` entries carry `combinesWith` when the file has it.

- [ ] **Step 1: Failing tests.** `combinesWith` naming an unknown Position, a Position itself, or a one-sided pair (`A: [B]` without `B: [A]`) is refused with the key's name; a
  complete one passes; `positionLetters` takes `15L`, refuses `15LX` and `15l`; `planPickup` naming another file's Position is refused; a file with two `CTR` and
  `planFields: ["*"]` is refused without `planPickup` and passes with it; `routeField('ZZZZ')` then answers that Position; a field inside a sector answers that sector.
- [ ] **Step 2:** `nice -n 19 node --test tests/facility-schema.test.mjs tests/facility-directory.test.mjs tests/flight-plans-post.test.mjs`. Expected: the new ones fail.
- [ ] **Step 3: Implement.** Letters become `/^[A-Z0-9]{1,3}$/`. `pickupTarget(facilityId)` answers `planPickupOf` first, then today's rule.
- [ ] **Step 4:** The same command passes. **Step 5:** Commit `feat(crc-sync): a facility file names which Positions combine`.

### Task 2: Connected sets

**Files:** Create `crc-sync/src/positions/connected.js`, `crc-sync/tests/positions-connected.test.mjs`.

**Interfaces, produces** (pure; `combines` is `combinesWith`, null means no rule):
- `isConnected(combines, positions: string[]) → boolean`
- `cutOff(combines, held: string[], given: string[]) → string[]`: what must go along, all parts but the largest; on equal size the part with the first id in `held` stays.

- [ ] **Step 1: Failing test**

```js
const row = { A: ['B'], B: ['A', 'C'], C: ['B', 'D'], D: ['C'] };
assert.equal(isConnected(row, ['A', 'B']), true);
assert.equal(isConnected(row, ['A', 'C']), false);
assert.equal(isConnected(row, []), true);
assert.equal(isConnected(null, ['A', 'C']), true);
assert.deepEqual(cutOff(row, ['A', 'B', 'C', 'D'], ['B']), ['A']);
assert.deepEqual(cutOff(row, ['A', 'B', 'C'], ['B']), ['C']);
assert.deepEqual(cutOff(row, ['A', 'B'], ['B']), []);
```

- [ ] **Step 2:** Fails (no module). **Step 3:** Implement. **Step 4:** Passes. **Step 5:** Commit.

### Task 3: The sectors out of the AIP

**Files:** Create `tools/fir_outlines/sectors.py`, `facility_file.py`, `test_sectors.py`. Modify `spec.py` (LTAA and LTBB become sector sources), `build.py` (`--sectors <text of ENR 2.1>`), `records.py`,
`report.py`. Generated: `crc-sync/config/efsp-facility-ankara.json`. Delete `efsp-facility-istanbul.json`. Start from
`openaip-cache/aip-sectors-2026-12-23/build-sectors-trial.py`, which does the parsing and closing.

**Interfaces, produces:**
- `read_sectors(text) → {(number, layer): Sector(points, floor, ceiling)}`; `neighbours(shapes, bands) → {position: [position]}`.
- Area codes `S15L-E`, `S15L-C`, `S15U-C`; owner and controlling Position `S15L`, …
- The Facility file: 48 Positions, role `CTR`, letters `15L`, both files' radar sites, `frequencyOwners` LTAA and LTBB, `combinesWith`, `planPickup: "S15L"`, `inbound`
  and `outbound` as today for each Position, `consolidation: {}`.

- [ ] **Step 1: Failing tests** (python `unittest`): 48 sectors; layers FL325 or FL355 and FL375 as in the design §4; `S15L` touches `S15U`, `S14L`, `S9L`, not `S14U`; `S14U` touches `S18L`; sectors 4 and 21, 2 and 20, 16
  and 19, 17 and 18 do not touch; every list is two-sided and all 48 are connected.
- [ ] **Step 2:** Run them through the `nix shell` line in `build.py`'s head; they fail. **Step 3:** Implement; the sectors share the FIRs' simplification, so borders to other countries stay equal.
- [ ] **Step 4: Build** into a new folder of `openaip-cache`. Expected in the report: 0 faults, at most 200 points per outline, 69 sector areas, no gap or overlap over 50 km² against the full FIRs, `S15L-E` leaves out `ADANA-MTMA` and
  `INCIRLIK-CTR`. Look at the map.
- [ ] **Step 5:** `sot/tools/import-outlines.ts` in a dry run against a local SOT, replacing `LTAA-*` and `LTBB-*`: accepted. A new test in `facility-load.test.mjs` compares `combinesWith` with the Positions of the file. Commit.

### Task 4: The box check

**Files:** Modify `crc-sync/src/airspace/geometry/jurisdiction.js`. Test `airspace-areas.test.mjs`.

- [ ] **Step 1: Failing test:** `areaAt` over 60 squares side by side reads the outline of at most 4 of them (a getter on `geometry.points` counts after a first warm-up call); a circle, a point on an edge and an area that excludes another answer as before.
- [ ] **Step 2:** Fails. **Step 3:** `boxOf(area)` in a `WeakMap` by area; a circle's box from its radius. **Step 4:** Passes; the measuring script shows less than 13 µs a point. **Step 5:** Commit.

### Task 5: The next receiver

**Files:** Create `crc-sync/src/flight/height-ahead.js`. Modify `flight/receivers.js`, `flight-runtime/lookups.js`. Test `flight-receivers`, `flight-runtime-lookups`, new `flight-height-ahead`.

**Interfaces, produces:**
- `heightAhead({ altFt, clearedFt, verticalFpm, groundSpeedKt }) → (nm) => altFt`: towards `clearedFt` at the present rate when it leads there, else 1,500 ft a minute; level when `clearedFt` is null.
- `nextOwners(points, isPassed, areas) → [{ to, facilityId }]`, `isPassed(area, to) → boolean`: areas looked past.
- `lookups.routes(from, flightId, destination)`: when the flight is in an area of another Position of the same controller, that Position is the one airspace route; else the search passes areas of the sender, of the
  sender's controller (`staffing.holderHats`), and of the sender's Facility whose owner has no `inbound` half.

- [ ] **Step 1: Failing tests** on a one-Facility kit of three sectors in a row, the last with an upper layer: `A` offers `B`; a controller of `A` and `B` offers `C` from `A`; with the flight already in `B`, `A` offers only `B`; a flight cleared from FL300 to FL360 offers the
  upper layer before it reaches FL325, a level one does not; a flight level on the dividing level gives the same single answer at every step. Incirlik: `AP` over `LC`'s area still offers no `LC` beyond its transfers.
- [ ] **Step 2:** `nice -n 19 node --test tests/flight-receivers.test.mjs tests/flight-runtime-lookups.test.mjs tests/flight-height-ahead.test.mjs`; new ones fail. **Step 3:** Implement. The old tests of `nextOwners` change only its second argument.
- [ ] **Step 4:** Passes, with `approach-cover`, `flight-effects-handoff` and `flight-scenarios` unedited. **Step 5:** Commit.

### Task 6: Strips inside a combination

**Files:** Create `crc-sync/src/flight-runtime/own-sectors.js`, `tests/own-sectors.test.mjs`. Modify `flight-runtime/index.js`, `app/tickers.js` (once a second, before `automation`).

**Interfaces, consumes:** `commands.enter`, `lookups.routes`, `staffing.holderHats`, `directory.combinesWith`. **Produces:** `createOwnSectors({ store, commands, lookupsFor, directory, staffing, graceOver }) → { tick() }`.

- [ ] **Step 1: Failing tests:** a flight that crosses from `A` into `B`, both held by one controller, is held by `B` after one tick, with one history item and its frequency still `A`; a player's flight too; a flight in nobody's combination is left alone; after `B` goes to somebody else its flights
  are `SENT` to `B`, and `voices/calls.js` makes one check-in at `B`; the same after a sign-off, where the automatic `B` then checks it in; in the grace of a lost connection nothing happens; a Facility without `combinesWith` is never touched.
- [ ] **Step 2:** Fails. **Step 3:** Implement: the move is `commands.enter({ hat: holder, sessionHats: holderHats(holder), text: 'HO <to>' })`; the frequency is a store input `{ source: 'world', fact: 'frequency', kind: 'send', args: { position: holder, mode: 'CONTACT' } }` when control is
  `HELD`, the frequency `ON_FREQUENCY` at another Position of the same Facility, and the two are not worked by one controller. No memory.
- [ ] **Step 4:** Passes. **Step 5:** Commit.

### Task 7: The automatic Center works one sector

**Files:** Modify `automation/index.js`, `automation/way-ahead.js`. Test `automation-way-ahead`, the automation tests on `centers-kit` with a fifth, one-Facility pair of sectors.

- [ ] **Step 1: Failing tests:** `wayAhead({ …, isOwn(area) })` in place of `fromFacility`; an automatic `A` hands to an automatic `B` of the same Facility and `B` checks the flight in; `A` hands to a human `B`; no offer goes back to the sector the flight came from.
- [ ] **Step 2:** Fails. **Step 3:** Implement. **Step 4:** Passes with the present automation tests. **Step 5:** Commit.

### Task 8: The traffic counts sectors

**Files:** Modify `traffic/{stretches,draw-route,room,spawner}.js`. Test `traffic-draw`, `traffic-fly`, `traffic-wiring`.

**Interfaces, produces:** `stretches(…)` yields one stretch per owner Position; `byFacility(stretches)` joins neighbours of one Facility. `drawRoute`'s result gains `sectors`.
`aimOf({ facilityId, directory, whoWorks }) → string[]`: the staffed Positions of the Facility, or all of them when none is.

- [ ] **Step 1: Failing tests:** a route that cuts 9 NM of a sector between two others is refused, 10 NM is taken; a route through two sectors of one Facility and no other is taken; the 50 NM rule counts the aimed Positions together; `heldFor` names the sector a flight holds for and
  closes only routes through it; a flight appears when its first sector is automatic though another of the Facility is staffed; with `B` staffed every new route leads through `B` and `flights` counts there, with nobody on it counts the Facility; at most 40 tries a minute.
- [ ] **Step 2:** Fails. **Step 3:** Implement. **Step 4:** Passes.
- [ ] **Step 5: Measure** 100 simulated minutes with `local-stack/overflights-warm.js`, three runs side by side: all automatic; 14 and 15 staffed; everything staffed. Expected: 0 refusals, the number in the staffed sectors near `flights` in the first two, new flights still coming in the third, the tick under today's time plus 20 %.
- [ ] **Step 6:** Commit. **First review** of Tasks 1 to 8, findings fixed.

### Task 9: The neighbour rule, ASK, GIVE, KEEP

**Files:** Create `crc-sync/src/positions/position-ask.js`, `tests/position-ask.test.mjs`. Modify `positions-wire.js`, `position-store.js` (`give`), `wire/refusals.js` (`NOT_ADJACENT`), `ws-hub.js` (`_answerWireFor`), `tools/wire-surface.js`.

**Interfaces, produces:**
- In: `efsp-position-ask { facilityId, positions }`, `efsp-position-answer { askId, answer: 'GIVE'|'KEEP' }`; each answered by its `-ack` (`answerFrame`).
- In: `efsp-position-draft { facilityId, positions }`; its ack carries `{ addable, droppable }`, the Positions that may be added to or left out of the draft. Applies nothing.
- Out to asker and holders: `efsp-position-asks { asks: [{ id, facilityId, from, positions, along }] }`, `along` from `cutOff`, one ask per holder.
- `positionStore.give(positions, fromControllerId, toControllerId)`: Primary to Primary in one step, never empty between.

- [ ] **Step 1: Failing tests:** a set that is not connected is refused `NOT_ADJACENT` and nothing changes; a set declared again after a reconnect is taken though a middle sector is somebody else's by now (they become Observer there); the draft answer for `B` out of `A B C` is addable `A C`, droppable `B`; asking for `B` out of `A B C` shows `along: ['C']`, GIVE moves both, and their flights are the other's; an open handoff into `B` is still open and seen by the new holder; KEEP ends the ask;
  it ends too when either signs off or the Position becomes free; GC at Incirlik can be asked for; only the holder may answer; a repeated `clientMutationId` is answered once.
- [ ] **Step 2:** Fails. **Step 3:** Implement on `wire/answer.js` and `replay.js`. **Step 4:** Passes with `efsp-position-store`. **Step 5:** `npm run wire:record`, commit.

### Task 10: What is picked

**Files:** Create `panels/sign-on/model.js`, `crc-desktop/tests/sign-on-model.test.mjs`. Pure, no DOM. Consumes `efsp-position-draft` (Task 9).

**Interfaces, produces:**
- `placesOf({ topology, areas, airports }) → [{ kind: 'AIRSPACE'|'AIRPORT', facilityId, id, area?, at?, positions }]`; layers of one outline are one place.
- `toggle(draft, positions, answer) → draft`: `answer` is the server's `{ addable, droppable }` for the Facility, or null where the topology has no `combinesWith` (free).
- `find(places, text) → positions`; `changesOf(signedOn, draft) → [{ facilityId, signedOn }]`; `startDraft(last, positions, selfId) → draft` without Positions somebody else holds or that no longer exist.

- [ ] **Step 1: Failing tests:** a Position not in `addable` is not added; a whole sector is added when one of its layers is `addable`; Incirlik `AP` and `NIC` are added freely; `find('15')`, `find('LTAG LC')`, `find('INC')`; with no areas and no airports `find` still lists every Position; `changesOf` names only
  Facilities that changed; `startDraft` leaves out a held and an unknown Position.
- [ ] **Step 2:** Fails. **Step 3:** Implement. **Step 4:** Passes, `module-graph` too. **Step 5:** Commit.

### Task 11: The sign-on map and the start

**Files:** Create `panels/sign-on/{map,column,ask,start}.js`, `css/sign-on.css`, `sign-on-map-style.json`, `e2e/sign-on.spec.js`. Modify `radar-panel.js` (its list goes), the top bar (POSITIONS button), `efsp-ws.js`, `efsp-messages.js`. Delete `acting-as-model.js` with its test. Rewrite the e2e helper that signs on.

**Consumes:** `airspace-shapes.js` `ringOf`, `airspace-store.js` `airspaceAreas`, `picture.js` `missionData.airports`, `combination-rules.js`. A second MapLibre instance with a plain style and the local glyphs does zoom, clicks and label collision; the sectors' small boxes are HTML markers.

- [ ] **Step 1: Failing Playwright spec, picking:** sign on to 14 and 15 with SIGN ON and see both in YOURS; nothing is sent before; one layer by its box; `FIND LTAG LC` and sign on; a second window asks for 15, the first sees `along` and gives it; with the SOT away a Position is still found; wheel zooms, dragging does not select.
- [ ] **Step 2: Failing Playwright spec, start:** after the login the map stands where the scope is; SIGN ON shows the scope over the airspace taken; a restart of the window has the same Positions picked and needs one click; one that somebody took is left out; a dropped connection does not open the map; Escape
  closes it with nothing sent; signing off everything brings it back; an ask marks the POSITIONS button while the map is closed.
- [ ] **Step 3:** Both fail. **Step 4:** Build it as in the mockup, with each Position's frequencies in the column. The last set is kept in `localStorage` at every SIGN ON. **Step 5:** Pass; `radio-only-graph` unedited; compare a screenshot with the mockup. **Step 6:** Commit.

### Task 12: Scope and radio

**Files:** Modify `atc-relation.js` consumers that assume one character, `radio-panel.js` (or a new `radio/fold-rows.js` when it would pass 300 lines). Test `atc-scope`, `radio-set`, the radio panel's.

- [ ] **Step 1: Failing tests:** 48 sector Positions show as one row that opens, all still tuned and in the POSITIONS group; Incirlik's radios keep their own rows; one sector alone looks as today; a contact held by `S15L` shows `15L`.
- [ ] **Step 2:** Fails. **Step 3:** Implement; `radio-set.js` and `link-groups.js` do not change. **Step 4:** Passes. **Step 5:** Commit.

### Task 13: Frequencies, documents, release rehearsal

- [ ] **Frequencies:** `sot/tools/frequencies-ankara.json`, one VHF per Position, key `LTAA/S14L`; `S15L` keeps `LTAA/CTR` and `LTAA/CTR-VHF`. AIP values in the group's order: every LOWER first, then MIDDLE, then UPPER. The nine left over take the lowest 25 kHz channels from 133.000 up that neither the AIP's list nor the SOT
  uses. UHF where the AIP has one for the group. Test: 48 different VHF values.
- [ ] **Documents:** one ADR (sectors, combinations, ASK, sign-on map; amends 0110, 0172, 0185), RUNBOOK ("Ankara's sectors": order, way back), glossary, CLAUDE.md, `docs/strip-commands.md` if an example names `CTR`.
- [ ] **All checks:** both unit suites, sot tests, lint, Playwright in shards, `git diff --check`, side by side as far as the machine allows.
- [ ] **Second review** of the whole branch, findings fixed.
- [ ] **Rehearsal** on a copy of production's state, local: the new crc-sync starts; no strip is held by a Position that is gone; areas and frequencies go in; the old areas file brings the old state back.
- [ ] **Stop.** Commit, push, merge, tag, Deploy approval and the change on the live SOT are the human's to allow. Order: no open strips and nobody on, Deploy, areas, frequencies, new CRC for everyone.
