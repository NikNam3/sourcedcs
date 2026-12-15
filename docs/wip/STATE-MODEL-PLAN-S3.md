# State model stage 3 (the strip client) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task
> (the human ruled: no subagents). Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** crc-desktop gets its flight strips back, on the flight wire: strips in sections, a command line, the request
button and the scope's data blocks, as the approved mockup shows them.

**Architecture:** The server decides, the client displays (H197). Part A closes the server gaps the mockup found and adds
one message, `flight-suggest`, which answers the words that are valid now for a strip. Part B builds the client in a new
folder `panels/flight/`: a leaf store fed by the three flight frames, pure modules that turn a record into text and rows,
and thin DOM views on top. Nothing in the client knows an ATC rule.

**Tech Stack:** crc-sync: Node CommonJS, `node --test`. crc-desktop: native ES modules, plain DOM, dockview, Playwright.

**Spec:** `docs/wip/DES-STATE-MODEL.md` (§5.4, §5.7, §6.1, §7, §11), `docs/wip/STATE-MODEL-S3-HANDOFF.md` (§3 wire,
§4, §7 mockup findings), `docs/parallel/decisions.md` H193–H281, and the mockup
`docs/wip/state-model-s3/mockup/` (its concept is approved; its code is throwaway: read it for behaviour, never import it).

## Global Constraints

- Work on branch `sm-s3`, worktree `/home/nklx/dev/personal/sourcedcs-sm3`. No subagents. No push without being asked.
- The client holds no model and no rule (H197). A commit waits for the server's answer, never optimistic.
- FAA text decides; every new refusal cites its paragraph in the code.
- No explanation text in the UI; tooltips are allowed. Never phraseology, never a "next action".
- Dark cockpit: grey when normal, amber when it waits or blocks, orange-red when it failed. One blue filled button, only
  for a request addressed to this hat.
- No buttons on a strip's face but the request button and `CI`; everything else is a field click or the `⋯` menu.
- Keyboard first. Every popup closes on Esc, on an outside click (both cancel) and on commit. Nothing commits on blur.
- One job per file, split before ~300 lines. Design for N Facilities, fields, runways and hats: no default, no first match.
- No quoted Position id, role, Facility id or fact-state outside the display maps (`no-position-ids` and Task 14's guard).
- Build DOM with `createElement`/`textContent`; `tests/html-sinks.test.mjs` guards `innerHTML`.
- The module graph stays without a cycle; production code puts nothing on `window`.
- Wire protocol stays 11 (unshipped): run `cd crc-sync && npm run wire:record` after a wire change.
- Tests: `nice -n 19`, only the named files per task; the full suites once, in Task 15.
- Commit messages end with `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`.

## Review Focus

1. Someone else changes the selected strip while the controller types: the typed text, the caret and the selection stay
   (Task 9).
2. The fact changed between reading and Enter: STALE_FACT is shown on that strip and the text stays in the line (Task 9).
3. The flight ends or leaves the list while its popup is open: the popup closes, nothing is sent to another strip (Task 10).
4. An approach controller with two fields types `ILS 05`: the runways that exist are offered whole, none is taken
   (Tasks 3 and 9, Konya fixture).
5. The connection drops with an entry unanswered: the line says so, the text stays, and after the reconnect the strip
   shows the server's truth (Task 6).

## File structure

**crc-sync, new:**
- `src/flight/suggest/index.js`: candidates, dry run, the answer for one subject and hat
- `src/flight/suggest/candidates.js`: what to try per record, from the facts (fixes, ends, receivers, other flights)
- `src/flight/suggest/retype.js`: a CHOOSE candidate as a whole entry
- `src/flight/grammar/route-words.js`: a typed or filed route as route names

**crc-desktop, new, all under `app/public/js/panels/flight/`:**

| file | job |
|---|---|
| `flight-store.js` | leaf: applies the frames, answers the state |
| `flight-ws.js` | the senders, the acks, the resync |
| `flight-messages.js` | registers the three frames and marks the bus |
| `fact-text.js` | a fact as strip text |
| `strip-marks.js` | the quiet indicators, request button texts |
| `refusal-words.js` | a flight refusal as a short sentence |
| `word-notes.js` | tooltip per typed word |
| `strip-rows.js` | hats → sections → groups → ordered rows |
| `selection.js` | leaf: the selected strip, shared with the scope |
| `command-line-model.js` | what a typed line means; pure |
| `suggestions.js` | asks for and keeps the valid words |
| `popup.js` | the one popup: open, close, Esc, outside click |
| `field-editor.js`, `strip-menu.js`, `runway-menu.js`, `new-strip.js` | one popup content each |
| `strip-view.js`, `section-view.js`, `head-view.js`, `command-line-view.js` | DOM |
| `strip-drag.js` | drag to reorder |
| `strips-panel.js` | mounts and redraws the panel |

Also `app/public/css/strips-panel.css`, and on the scope side `app/public/js/atc-relation.js` (split out of
`atc-scope.js`, which is at 475 lines).

---

## Part A: the server

### Task 1: A closed runway takes no clearance

**Files:** Modify `crc-sync/src/flight/effects/runway-checks.js`, `src/flight/refusal.js`, `src/flight/world-reads.js`;
test `tests/flight-runway-checks.test.mjs`, `tests/flight-kit.test.mjs` (the code list).

**Interfaces:** Produces refusal code `RUNWAY_NOT_OPEN` with `detail` = `<end>: <state>`;
`runwayStatusOf(world, end) -> 'OPEN'|'CLOSED'|'SUSPENDED_WORKS'|'SUSPENDED_INSPECTION'|null` in `world-reads.js`.

- [ ] **Step 1: Failing tests.** For each of `luaw`, `takeoff`, `land` and each state but OPEN:
  `assert.equal(checkRunway(input, world, ctx).refusal, 'RUNWAY_NOT_OPEN')`. With OPEN, and with no runway place in the
  world, the result is as before. The other end of the same pavement is refused too. `continue` and `cancelTakeoff` are
  never refused. The check comes before NOT_RELEASED.
- [ ] **Step 2:** `nice -n 19 node --test tests/flight-runway-checks.test.mjs`: the new cases fail.
- [ ] **Step 3:** Add the code and the check as the first line of `checkRunway` after `field` is known. Cite
  `7110.65 3-3-2` ("a clearance cannot be issued").
- [ ] **Step 4:** Both test files pass. **Step 5:** Commit `fix(crc-sync): a closed runway takes no clearance (3-3-2)`.

### Task 2: Entries as a controller types them

**Files:** Create `src/flight/grammar/route-words.js`; modify `grammar/lateral.js`, `grammar/clearance.js`,
`grammar/surface.js`, `grammar/runway-token.js`, `effects/rows-clearance.js`, `facts/lateral-route.js`,
`src/flight-runtime/plans/plan-link.js` (`filedPlanOf` gains `route: string|null`), `lookups.js` (its comment);
test `tests/flight-grammar.test.mjs`, `tests/flight-effects.test.mjs`, new `tests/flight-route-words.test.mjs`.

**Interfaces:** Produces `routeWords(words, { departure, destination }) -> string[]`.

- [ ] **Step 1: Failing tests.**

```js
const ends = { departure: 'LTAG', destination: 'LCRA' };
assert.deepEqual(routeWords(['LTAG', 'DCT', 'TARSU', 'UL620', 'MANAZ', 'DCT', 'LCRA'], ends), ['TARSU', 'UL620', 'MANAZ']);
assert.deepEqual(routeWords(['DCT', 'XXXXX'], ends), ['XXXXX']);      // unknown names stay: the transition refuses them
assert.deepEqual(routeWords(['TARSU', 'LTAF'], ends), ['TARSU', 'LTAF']); // an airport that is neither end stays
```

  Engine: `CLR DCT TARSU DCT MANAZ DCT LCRA` and `RTE …` are accepted with that plan; `CLR LTAG DCT` (no names left) is
  BAD_ARGS `missing route`. `CAF` and `CLR` both fill `lateral.values.route` (from the filed plan, from the typed
  route), so `DCT MANAZ` afterwards leaves `['MANAZ', …]`. `CAF` with a filed route naming an unknown fix is accepted and
  leaves `lateral.route` as it was (a clearance as filed is never refused over map data). A `CAF`/`CLR` undo restores both.
  Surface: `CTO`, `LUAW`, `CONT`, `L`, `TG`, `SG`, `LA`, `OPT` and `HS` without a runway take the flight's own end: its
  `surface.runwayEnd`, else its approach's, else its only `holdShort` end; with none, BAD_ARGS `missing runway`.
- [ ] **Step 2:** Run the three files; the new cases fail.
- [ ] **Step 3:** Implement. The route fill is one new effect row in `rows-clearance.js` (`'33'`, cite `H195; TBL 2-3-11
  CAF`) emitting `input(id, 'lateral', 'route', { route })` only when the lateral state is ROUTE or DIRECT and every name
  passes `routeRefusal`. The own-end rule is one function `ownEnd(ctx)` in `runway-token.js`.
- [ ] **Step 4:** They pass, and `tests/flight-scenarios.test.mjs` with them. **Step 5:** Commit
  `feat(crc-sync): routes and runway words as a controller types them`.

### Task 3: The words that are valid now

**Files:** Create `src/flight/suggest/{index,candidates,retype}.js`; modify `src/flight-runtime/wire/{messages,handle,index,frames,refusal-scope}.js`;
test new `tests/flight-suggest.test.mjs`, `tests/flight-wire.test.mjs`.

**Interfaces:**
- Produces `suggestFor(world, subjectId, hat, sessionHats, ctx) -> [{ text, open, fact }]`. `open: true` means the text
  ends where the controller types on (`'DCT '`, `'FH'`). `fact` is the fact or relation it writes.
- Wire: client `flight-suggest { clientMutationId, hat, subjectId }` → sender alone
  `flight-suggestions { version, clientMutationId, hat, subjectId, flightSeq, words }`; a subject the session does not see
  → `flight-ack` `UNKNOWN_SUBJECT`.
- A `CHOOSE` refusal in a `flight-ack` gains `entries: string[]`, each a whole entry that answers it.

- [ ] **Step 1: Failing tests** over the shipped Incirlik file: a parked uncleared flight at CD offers `CAF`, `CLR ` and
  no `ILS 05`, `GA`, `RC`; at LC holding short of 05, released, it offers `LUAW 05`, `CTO 05` and not `CTO 23`; with the
  runway closed neither; an airborne inbound at AP offers `ILS 05`, `ILS 23`, `DCT <each fix of its route>`, `FH` open;
  `FC`/`MON`/`HO` are offered only for Positions with a route; a place offers `RQD` or `AUTO`, whichever is not set.
  Every word that is not `open` is accepted when sent unchanged. The world is the same object before and after. A second
  `flight-suggest` with the same id is answered afresh (not from the replay cache). Konya: `ILS 05` typed by `KONYA_AP`
  (two fields; only LTAN has an 05) answers `CHOOSE` with `entries` `['ILS LTAN/05']`; a word valid at both fields lists both.
- [ ] **Step 2:** They fail. **Step 3:** Implement: each candidate is dry-run through `parseEntry`, then the engine's
  `apply`, on the store's world with a `nextId` that mints nothing real; an `open` word is tried with a sample. Not
  offered, though the engine takes them: approaches, holds, `GA`, `PAT`, `MA`, `CXL`, `RC`, vertical `DVIA`, `PD`, `CRZ`
  and the flight-to-flight relations for a flight on the ground (one frozen table `AIRBORNE_ONLY` in `candidates.js`,
  with its reason); a controller who types one is not stopped. `retype` tries, per candidate, each word replaced and the
  candidate inserted as word 2, and keeps the first form the dry run takes.
- [ ] **Step 4:** Pass; one more test asserts under 50 ms for one subject with 60 flights in the world.
- [ ] **Step 5:** `npm run wire:record`, then commit `feat(crc-sync): flight-suggest, the words valid now for a strip`.

### Task 4: The holder always sees the strip

**Files:** Modify `src/flight/sections.js`, `src/flight/engine/derive.js`, `config/efsp-facility-incirlik.json`,
`src/efsp/facility-topology.js`, and `crc-desktop/app/public/js/panels/efsp/facility-topology.js`; test
`tests/flight-sections.test.mjs`, `tests/flight-engine-requests.test.mjs`, `tests/facility-load.test.mjs`,
`tests/facility-directory.test.mjs`, crc-desktop's `tests/facility-topology-store.test.mjs`.

**Interfaces:** Each Position of the snapshot's `facilityTopology` gains `sections: string[]` (the file's order, empty
ones too), `mayCreate: boolean` and `startsAirborne: boolean` (true when it works no field, owns airspace or owns a
runway). Client: `sectionsOf(positionId)`, `mayCreate(positionId)`, `startsAirborne(positionId)`.

- [ ] **Step 1: Failing tests.**
  - Incirlik: `mayCreate('LC')` and `mayCreate('AP')` are true (H281); LC's sections end with `transit`.
  - A flight whose section a Position does not list, held by that Position, is placed in the first section it lists.
    Not held: still `null`.
  - An airborne VFR flight with no plan and `PAT DOWNWIND` at a one-field tower is `inbound`.
  - The topology says OPS, CD, LC, AP may create; LC and AP start airborne, OPS and CD do not; the client reads it.
  - One session holding AP and LC types `FC LC`: control is `HELD` by LC in the same item, no CHECK_IN is waited for
    (H199 "combined Positions move at once"); the frequency is SENT to LC. The same with a route whose trigger is
    `AIRBORNE` keeps waiting for AIRBORNE. Two sessions: CHECK_IN as before.
- [ ] **Step 2:** They fail. **Step 3:** Implement: `sectionOf` takes the fallback after `placement`; the pattern's field
  is an arrival field; `openRequest` drops a `CHECK_IN` trigger from a self-coordinated `control agree` whose `from` is
  one of the session's hats.
- [ ] **Step 4:** Pass, with `tests/flight-scenarios.test.mjs`; `npm run wire:record -- --bump` only if the recorder
  asks (11 is unshipped). **Step 5:** Commit
  `feat(crc-sync): the holder always sees its strip; LC and AP make strips (H281)`.

---

## Part B: the client

### Task 5: The flight store

**Files:** Create `panels/flight/flight-store.js`, `panels/flight/selection.js`; test new `tests/flight-store.test.mjs`.

**Interfaces (Produces):**
- `applyFlightSnapshot(msg)`, `applyFlightDelta(msg) -> boolean` (false: stale or another epoch, nothing applied),
  `clearFlights()`
- `flightHats()`, `flightRecords()`, `flightRecord(id)`, `flightPlaces()`, `openRequestsFor(id)`, `relationsOf(id)`,
  `sectionAt(id, hat)`, `optionsAt(id, hat)`, `viewMarksAt(facilityId, id)`, `itemsOf(id)`, `flightPosition() -> { seq, epoch }|null`,
  `flightByTrack(trackId) -> record|null` (from `bindings.track`)
- `selectStrip(id, hat)`, `clearSelection()`, `selectedStrip() -> { id, hat }|null`

- [ ] **Step 1: Failing tests** with frames recorded from the real server: the test builds them with crc-sync's
  `tests/helpers/flight-wire-kit.mjs`, so the two sides cannot drift. After N entries the client's state equals a fresh
  `flight-snapshot`'s (records, relations, requests, places, views, sections, options; items as a set of ids). A delta
  below the last `flightSeq` changes nothing. A removed record takes its sections, options and selection with it. A
  snapshot of another mission replaces all.
- [ ] **Step 2–4:** Fail, implement, pass. The file imports nothing. **Step 5:** Commit
  `feat(crc-desktop): the flight store`.

### Task 6: Sending, acks, resync

**Files:** Create `panels/flight/flight-ws.js`, `flight-messages.js`, `refusal-words.js`; modify
`panels/efsp/efsp-change-bus.js` (topics `flights`, `selection`), `main.js`, `tests/ws-message-contract.test.mjs`
(empty `STAGE_3_FRAMES`/`STAGE_3_MESSAGES`); test new `tests/flight-ws.test.mjs`.

**Interfaces (Produces):** `sendEntry(hat, subjectId, text, basedOnVersion)`, `sendAnswer(hat, requestId, answer, args)`,
`sendUndo(hat, id)`, `sendCreate(hat, spec)`, `sendEnd(hat, id)`, `sendBind(hat, id, trackId)`, `sendView(hat, id, marks)`,
`askWords(hat, id)`; each returns `Promise<Ack>` (never rejects; a dead socket resolves
`{ ok: false, refusal: { code: 'NOT_CONNECTED' | 'CONNECTION_LOST' } }`). `refusalWords(refusal) -> string`.

- [ ] **Step 1: Failing tests.** Every message carries `version: 1` and a fresh id. The ack resolves the right promise
  when two are open. A heartbeat whose `flightSeq` is ahead twice in a row, or whose `flightEpoch` differs, sends one
  `flight-resync`, and no second one until a snapshot came or 10 beats passed. A dropped socket resolves every open
  promise `CONNECTION_LOST` (Review Focus 5). Every code of crc-sync's `REFUSALS` plus `INTERNAL_ERROR`,
  `NOT_CONNECTED`, `CONNECTION_LOST` has wording of at most 60 characters (the test reads the server's list).
- [ ] **Step 2–4:** Fail, implement over the existing `sendEfsp`, pass, with `ws-message-contract` and
  `efsp-change-bus`. **Step 5:** Commit `feat(crc-desktop): the flight wire's client half`.

### Task 7: A record as strip text

**Files:** Create `fact-text.js`, `strip-marks.js`, `word-notes.js`, `strip-rows.js`; test new
`tests/flight-fact-text.test.mjs`, `tests/flight-strip-rows.test.mjs`.

**Interfaces (Produces):**
- `factText(fact, record) -> string` ('' when nothing to say), `instructionText(record)`, `routeText(record)`,
  `previousText(fact, record, items) -> string|null` (the struck value, from the items' `from`)
- `marksOf(record, hat, { requests, relations, nameOf }) -> [{ text, tone: 'quiet'|'attn'|'bad', tip }]`,
  `requestButton(request) -> { label, tip }`, `wordNote(text) -> string`
- `stripRows({ hats, sectionsOf, store, held }) -> [{ hat, section, group, strips: [{ id, hat, key }] }]`

- [ ] **Step 1: Failing tests.** A table, one row per state of every registered flight fact (the test reads crc-sync's
  registry, so a new state fails it). Values as in the mockup: `TX A B HS 05`, `HS 05`, `CTO 05`, `CAF HFR`,
  `CAF REL@1432 V1445`, `050B070`, `CVIA 240`, `S250+`, `M82`, `TL270`, `H TARSU N EFC 1510`, `ILS 05`. An altitude
  entered as 240 then 310 gives `previousText` `240`; an undo of it gives none. Control held elsewhere, an open offer, a
  sent frequency, an emergency and lost radar each give one mark; a normal flight gives none.
  Rows: per hat in the facility's section order; by the hat's Facility's manual order, then `sortKey`; grouped only when
  a section has more than one group; a flight two hats list is in both (H280); `held` (the order frozen while the pointer
  is over the list) wins.
- [ ] **Step 2–4:** Fail, implement, pass. **Step 5:** Commit `feat(crc-desktop): strip text and rows`.

### Task 8: The STRIPS panel

**Files:** Create `strips-panel.js`, `section-view.js`, `strip-view.js`, `head-view.js`, `css/strips-panel.css`; modify
`index.html`, `dock.js` (component and panel id `strips`, title `STRIPS`, its own split left of the map, first width
480 px), `main.js`; test `tests/flight-strips-panel.test.mjs` (dom-stub), new `e2e/strips-panel.spec.js`.

**Interfaces (Consumes):** Tasks 5–7. **Produces:** `initStripsPanel() -> { onShow }`; each strip element carries
`data-strip="<id>@<hat>"`, each clickable field `data-fact`.

- [ ] **Step 1: Failing tests.** Unit: the request button appears for a request to this hat and nobody else's; a fact
  with `writable: false` is text, not a button, and its `reason` is the tooltip; a dimmed strip has no buttons; the
  runway chip is amber only when REQUIRED or not OPEN; the header shows every hat the server says the session covers.
  e2e: at 320, 480 and 900 px panel width nothing is cut or overflows sideways; a saved layout with the panel restores.
- [ ] **Step 2–4:** Fail, implement, pass. Layout: fixed tab of 112 px (callsign, type/wake, code, VFR/SVFR), fields that
  wrap, the route on its own full line with the current instruction in front. Colours are `efsp-panel.css`'s tokens. The
  panel redraws on `flights`, `selection`, `positions`, `snapshot`; rows are keyed and only changed strips are replaced, so
  focus, scroll and an open popup's anchor survive.
  The panel starts closed and opens from PANELS, like the others; a saved layout remembers it.
- [ ] **Step 5:** Commit `feat(crc-desktop): the STRIPS panel`.
- [ ] **Step 6 (mid review):** Read the whole diff since `sm-s2` against this plan and the Global Constraints; fix what it
  finds before Task 9.

### Task 9: The command line

**Files:** Create `command-line-model.js`, `command-line-view.js`, `suggestions.js`; test new
`tests/flight-command-line.test.mjs`, `tests/flight-suggestions.test.mjs`, `e2e/strips-command-line.spec.js`.

**Interfaces (Produces):**
- `readLine(text, { strips, selected, words, runways }) -> { kind: 'select', strip } | { kind: 'entry', strip, text, then? } | { kind: 'place', placeId, text } | { kind: 'choose', strips } | { kind: 'none' }`
- `matchWords(text, words) -> [{ text, open, fact }]`, `completeWord(text, words) -> string`
- `currentWords() -> words`, `refreshWords()` (asked at selection and 150 ms after the last delta that touches the
  selected strip; an answer for another selection is dropped)

- [ ] **Step 1: Failing tests, the model.** `V11` selects VIPER11; `V11 CAF` enters on it; `V11` with VIPER11 and VADER11
  chooses; a word the selected strip takes beats a callsign; `05 RQD` goes to the place. `completeWord('CTO', words)` is
  `'CTO 05'` when exactly one closed word extends it, else the text as typed. A word with more than two endings is shown
  once (`VS …`) until it is typed.
- [ ] **Step 2: Failing tests, the view.** Enter sends; ok empties the line; a refusal keeps the text and shows one
  orange line with the callsign; choosing another strip drops a refused text, never a fresh one. A `CHOOSE` shows its
  `entries` as chips and sends the one picked (Review Focus 4). Tab and ↓ ↑ move through the chips, Enter takes one, an
  `open` one goes into the line. On an empty line ↑ ↓ move the selection, Ctrl+Z undoes, Esc deselects, and Space grants
  the selected strip's oldest request, else enters `CI` when the flight was sent to this hat, else selects the strip with
  the oldest request. A delta for the selected strip while typing leaves text, caret and highlight (Review Focus 1).
  STALE_FACT keeps the text (Review Focus 2): `basedOnVersion` is the version drawn when the line was last changed, not
  the newest.
- [ ] **Step 3–4:** Implement, pass. The line takes the focus after a click on a strip or on a track whose flight is on a
  strip, never on its own, so PTT keys and other panels keep theirs.
- [ ] **Step 5:** Commit `feat(crc-desktop): the strip command line`.

### Task 10: Fields, menus, new strips

**Files:** Create `popup.js`, `field-editor.js`, `strip-menu.js`, `runway-menu.js`, `new-strip.js`, `strip-drag.js`; test new
`tests/flight-popups.test.mjs`, `e2e/strips-popups.spec.js`.

**Interfaces (Produces):** `openPopup(anchor, content, { onClose })`, `closePopup()`; one is open at a time.

- [ ] **Step 1: Failing tests.** Esc closes it wherever the focus is; an outside click closes it, sends nothing and does
  not act on what lies under it; commit closes; a refusal stays in the popup. It closes when its flight leaves the list
  (Review Focus 3). The field editor shows only words of its fact. The route editor opens with the whole route selected,
  sends `CLR …` before the clearance and `RTE …` after it, and sends nothing when unchanged. `⋯` has Unable and Stand by
  (only with a request), Undo, Bind or Unbind, Drop, five colours and none, Remarks. `+` exists only for a hat that may
  create; OPS and CD start on the ground, the others airborne, by the topology's `startsAirborne` (Task 4), not by name. Dropping a
  strip on another sends one `flight-view` with `order` per moved strip; a drop in another section does nothing.
- [ ] **Step 2–4:** Fail, implement, pass. Which word clears and which re-routes is the server's to say: the editor takes
  the one `open` word among `CLR ` and `RTE ` that the suggestions contain.
- [ ] **Step 5:** Commit `feat(crc-desktop): strip fields, menus and new strips`.

### Task 11: The scope knows its flights

**Files:** Create `app/public/js/atc-relation.js` (moved from `atc-scope.js`, rewritten on records); modify
`atc-scope.js`, `track-label.js`, `map-interactions.js`, `geojson.js` (filed route of the selected strip); test
`tests/atc-scope.test.mjs`, new `tests/atc-relation.test.mjs`, new `e2e/strips-scope.spec.js`.

**Interfaces:** Consumes `flightByTrack`, `openRequestsFor`, `sendAnswer`, `selectStrip`. Produces
`atcRelation(track, record, requests, relations, acting, letterOf) -> rel` with the keys `atcView` reads today
(`associated, owner, ownerLetter, mine, handoffIn, handoffOut, handoffDone, poIn, poOut`); `tofi` goes (tactical, H204).

- [ ] **Step 1: Failing tests.** Held by me, by another, nobody; an offer to me, from me, accepted by the other; a
  point-out to and from me: each gives the block kind and colour the old strip rows gave for the same case (port the
  existing table). A click on a target offered to me sends `grant`; a click on any target with a strip selects it, and
  selecting a strip highlights its target. The block's second line shows the assigned altitude and code from the record.
  A record the session does not see leaves the target an LDB. Binding: after ⋯ Bind, the next click on an unassociated
  target sends `flight-bind`; Esc cancels.
- [ ] **Step 2–4:** Fail, implement, pass. **Step 5:** Commit `feat(crc-desktop): data blocks and handoffs on the scope`.

### Task 12: The walks in a real browser

**Files:** Create `e2e/strips-walk.spec.js`, `e2e/helpers/flights.js`; modify `e2e/helpers/modules.js`,
`e2e/helpers/harness-env.js` (drop `CRCSYNC_EFSP_BOARD_SNAPSHOT_PATH`).

- [ ] **Step 1:** Write the walks against the harness server with the fake DCS, two browser contexts as two controllers,
  keyboard only: (a) CD `V11 CAF`, `FC`; GC Space, `TX A B HS 05`, `FC LC`; LC Space, `CTO`; airborne; AP accepts,
  `240`, `DCT`. (b) the same with `05 RQD`: LC's `CTO` is refused "not released", AP Space, LC `CTO`. (c) an arrival:
  CTR→AP→LC→GC→`PRK`, then the strip is gone. (d) a go-around back to AP. (e) a VFR aircraft LC makes with `+`, `PAT`,
  `TG`, `L`, `PRK`. (f) one controller with AP and LC: `FC LC` moves the strip without a second key. (g) an undo of
  `CAF`. (h) reload in the middle: the same strips.
- [ ] **Step 2:** `cd crc-desktop && nice -n 19 npx playwright test strips-`: all pass, no console errors. Fix what fails
  in the task's file it belongs to.
- [ ] **Step 3:** Commit `test(crc-desktop): the strip walks, keyboard only`.

### Task 13: You try it (the human's gate)

- [ ] **Step 1:** Start crc-sync and crc-desktop locally on `sm-s3` with the fake DCS and made-up flight plans; tell the
  human the one command to open it.
- [ ] **Step 2:** The human works a departure and an arrival and says what is slow or wrong. Fix, or write a ruling.
  Do not go on before they say so.

### Task 14: Guards, cleanup, documents

**Files:** Create `crc-desktop/tests/flight-client-no-rules.test.mjs`; modify `crc-sync/src/surveillance/{identity,presentation}.js`,
`conflict-alert.js`, `ws-hub.js` (`flightDataId` → `flightId`, `flightDataCallsign` → `callsign`, `flightDataType` → `type`,
in the surveillance identity only; the airspace store's persisted keys stay); delete `docs/wip/state-model-s3/mockup/`;
write `docs/adr/0178-the-strip-client-displays-what-the-server-describes.md`; rewrite `docs/efsp-usage-guide.md` for the
new panel; update `CLAUDE.md`, `crc-desktop/README.md`, `docs/efsp-briefing.md`, `DES-STATE-MODEL.md` §12.

- [ ] **Step 1:** The guard fails when a file under `panels/flight/` other than `fact-text.js`, `strip-marks.js` and
  `word-notes.js` quotes a fact state or a typed word (read from crc-sync's registry and grammar), with a listed
  exception per word that must stay (`UN`, `SB`, `CI`, `CLR `, `RTE `). Prove it once by adding a quoted `'TAXIING'`.
- [ ] **Step 2:** The renames, with `tests/*surveillance*`, `*conflict*`, `*identity*` in crc-sync. `npm run wire:record`.
- [ ] **Step 3:** The documents. **Step 4:** Commit in three: guard, renames, docs.

### Task 15: Full check and the stage 4 handoff

- [ ] **Step 1:** `nice -n 19 npm test` in crc-sync and in crc-desktop (and `crc-desktop/app`'s lint if it has one): all
  pass. `npm run e2e:sharded` with at most 2 lanes: all pass.
- [ ] **Step 2:** One review of the whole branch, in this session, against this plan and DES §5–§7; fix what it finds.
- [ ] **Step 3:** Write `docs/wip/STATE-MODEL-S4-HANDOFF.md` (stage 4: the alerts and add-ons, the losses still open) and
  mark the S3 handoff as superseded. Commit.

---

## Not in this plan

- Stage 4: every alert, SFA, PAR, METRICS, time chains, stereo routes, ATIS, the ATC session's SUPPRESS for a conflict
  alert, flights on the airspace cards. The carrier, then tactical (H204). Release and merge (stage 5 and 6).
- The FREQUENCIES panel's ADD SFA on a fresh SOT (with SFA, stage 4).
- The aircraft category, high-altitude approach and missed-approach data rules (handoff §4): no data yet.

## Calls I made, for the human to check

1. A controller may still **type** an odd entry the suggestions do not offer (`ILS 05` while parked). Offering is
   filtered, typing is not blocked, except where an FAA paragraph forbids it (Task 1).
2. "Combined Positions move at once" (H199) applies to a handoff that waits for the **check-in**. One that waits for
   takeoff still waits, so a departure stays on the tower's list until it is airborne.
3. `CAF` is never refused because the filed route names a fix the map does not have.
4. The command line takes the keyboard only after a click on a strip or its target, so push-to-talk keys keep working.
5. Binding a target by hand is in the `⋯` menu, then a click on the target.
