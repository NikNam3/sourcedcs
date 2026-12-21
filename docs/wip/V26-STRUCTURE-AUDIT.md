# v2.6.0 structure audit: old structure and duplicates

Written 2026-12-21 against `sm-s3` at `c4da3bc6`, plus the uncommitted `v26-wx` worktree. `v26-par` and `v26-pickups`
have no commits yet and no plan files. Method: an import graph from `server.js` and the client entry points (what can
still run), the old-model words (`BoardStore`, `stripType`, `NLA`, `airspace-store`, `suaStatus`, `IN_AREA`, …), the
same function defined in more than one file, and a reading of every `src/efsp/` module and its importers.

**Verdict.** The state model itself is clean. None of the removed systems has come back: there is one airspace system,
no Board, no NLA, and no `IN_AREA`/`PART`/`CLC`/`CLB`. The problems are in what stage 2 **kept** of the old EFSP
(`src/efsp/`, 2,950 lines plus 2,545 of carrier code). It still runs its own message framework, its own audit log,
its own replay cache, its own refusal shape and its own way of reading the facility files. New 2.6.0 work has been
built on that kept layer: the stereo FILE message, the alert code and the weather lane's ATIS frequency input.

## 1. Two of everything in the kept layer (the real duplicates)

| question | new answer (state model, airspace) | old answer still running | who still uses the old one |
|---|---|---|---|
| how a client message is handled, acked and replayed | `flight-runtime/wire/index.js`, `airspace/wire.js` (a small handler plus `flight-runtime/wire/replay.js`) | `efsp/wire/skeleton.js` + `slots.js` + `families/` + `efsp/sync/replay-cache.js` (~400 lines; built for about ten Board families, still holds `efsp-mutation`, `primary-at-facility` and the Board's `forBoard()` cache shape) | two message types: `efsp-frequency-mutation` and **`efsp-plan-file` (new, stereo, 2026-12-21)** |
| the audit of what was changed or refused | `flight-runtime/store/history-log.js` (+ `jsonl.js`, `retention.js`) | `efsp/mutation-log.js` (213) + `efsp/instrumentation-config.js` (129) + `wire/refusal-audit.js` | only frequency and FILE refusals; the `metrics` and `trafficCount` sections of `efsp-instrumentation.json` are read by nothing (and name a `CARRIER` Facility that does not exist) |
| how a refusal looks on the wire | `{ ok:false, refusal:{ code, detail, by? } }` (`flight/refusal.js`, `airspace/refusal.js`) | `{ ok:false, reason, detail }` with codes in `efsp/refusal-codes.js` (which the server no longer loads; only a client test reads it) | frequency, FILE |
| how a refusal is worded in the client | `panels/flight/refusal-words.js` | `panels/efsp/panel/refusal.js` `refusalSentence` | FREQUENCIES panel, **FILE popup (new)**, **the ATIS section (`v26-wx`, new)** |
| asking the facility files | `facility/directory.js` (`facilityIds`, `positionsOf`, `consolidationOf`, …) | `efsp/kept-facility.js` + `facility-positions.js` + `facility-frequencies.js` + `facility-lookup.js` (184 lines of the old getters over the directory: `getFacilityIds`, `getPositionSet`, `getConsolidation`, …) | position stores, coverage, frequencies, `app/monitors.js`, **`alerts/conflict-roles.js` (new, stage 4)** |
| sending a request and getting its answer (client) | `sendForAnswer` in `efsp-ws.js` (flight, airspace and FILE all use it) | — | **`v26-wx` `panels/airport/atis-section.js` adds a third ack path: raw `sendToSync` with its own `requestId` map** |

The fix is one pattern for each row, with the old side deleted (part 2 and part 3 below).

## 2. Dead code (nothing reaches it from `server.js`)

About 3,200 lines in crc-sync `src/`, plus their tests and shipped config:

- `efsp/carrier/`: `carrier-state`, `marshal-stack` (795 lines), `flight-record`, `handoffs` (still `stripType`/`states`
  and the NLA), `recovery-case`, `recovery-tuning`, `create-seed`, `strip-types`, `hull-binding`, `index`, `sun`
  (≈2,100 lines; the flight model has its own `flight/sun.js`). Still live: `angles.js` (magnetic), `hull-config.js` and
  `ship-state.js` (radar coverage of hulls). H204 says carrier comes back later as its own machine, so this code is
  history, and git keeps it.
- `efsp/altitude-band.js` (129), `comm-card.js` (63, plus `config/comm-card.json`), `service-token.js` (38: the airspace
  registry route it guarded has gone), `efsp/refusal-codes.js` (only a client test reads it).
- Kept on purpose: `surveillance/par.js` and `par-tuning.js` (the PAR lane decides whether to reuse them),
  `flight/scenario/` and `flight/facts/separation.js` (the scenario test harness).

The client has no dead modules (every file is reachable from `main.js`, `radio-only-main.js` or `server.js`).

## 3. Small copies

- Great-circle maths: `bearingDeg` in `flight-runtime/nav.js`, `coverage.js` and `terrain.js`; `haversine` in `geo.js`,
  `nav.js`, `terrain.js` and `flight/receivers.js`. These should be one module, `geo.js`.
- `hashId` is the same code in `surveillance/transponder.js` and `datalink.js`.
- Stale comments describe the Board as if it still existed (`BoardStore`, `applyMutation`, the NLA latch) in
  `efsp/sync/replay-cache.js`, `efsp/position-store.js`, `efsp/flight-plan-lookup.js`, `app/tickers.js` and
  `state-paths.js` (`efsp-board.json`, `efsp-mutations.jsonl`).
- Left alone, because their purposes differ and each is documented: `geo.checkOnGround` (radar masking) next to
  `efsp/airborne.js` (the airborne hint), and the MARSA read in `alerts/inhibits.js` next to the one in
  `flight/facts/separation.js` (scenarios only).

## 4. In the lanes

- **`v26-wx`** (uncommitted): it moves the right way, deleting `apt-config`, `atis-store`, `atis-transmit` and the old
  APRT panel. Two things should change before it merges:
  - It cites **ADR 0187**, which is taken by stereo routes, in `http-routes.js`, `sim-wiring.js`, `world-reads.js` and
    `refusal.js`. The memory note reserves 0188/0189 for it.
  - The ATIS frequency input sends through raw `sendToSync` with its own `requestId` map and words refusals with the
    old `refusalSentence`. It should use `sendForAnswer` and `refusal-words.js`.
- **`v26-par` / `v26-pickups`** (planning now): neither should add a family to `efsp/wire/` or read the old facility
  getters. A new message gets a handler on the `airspace/wire.js` pattern (or goes on the flight wire); facility
  questions go to `directory`; refusals use the new shape.

## 5. Fix plan, in order

1. **Dead code and small copies** (part 2 and part 3). This touches no file `v26-wx` changes, apart from the comments in
   `state-paths.js`, which wait for step 2. It can be built now on a branch from `sm-s3`.
2. **One change wire, one refusal shape, one audit** (part 1, rows 1–4 and 6). Do it after `v26-wx` merges, because that
   lane edits `families/frequency.js`, `frequency-send.js` and `service-frequencies.js`:
   - frequency and FILE each become a small handler on the `airspace/wire.js` pattern, sharing `replay.js`;
   - refusals take the `{ code, detail }` shape, and the client words them all with `refusal-words.js`;
   - delete `skeleton.js`, `slots.js`, `families/`, `sync/replay-cache.js`, `refusal-audit.js`, `mutation-log.js`,
     `instrumentation-config.js` (with its config file), `panel/refusal.js` and `refusal-codes.js`;
   - the wire protocol changes, so run `npm run wire:record`.
   The ~760 lines of framework become about 150.
3. **One way to ask the facility files** (part 1, row 5): the callers move to `directory`, and `kept-facility.js`,
   `facility-positions.js`, `facility-frequencies.js` and `facility-lookup.js` go. Anything `directory` lacks today
   (position class, radars, Mode C intruder, frequency owners) becomes a `directory` member.
4. **Optional, last: names.** After steps 2 and 3, what remains in `src/efsp/` is position staffing, station
   frequencies, the code allocator, stereo routes and plan time. Moving each into a folder named for what it is
   (`positions/`, `frequencies/`, `codes/`, the `plans/` that already exists) ends the "kept EFSP" bucket. This is
   churn with no behaviour change, so it is worth doing only together with step 2.

Not proposed: folding the code allocator's file (`efsp-stores.json`, a registry with one entry) into the flight store.
It would change a state file that the release conversion (`tools/split-board.js`) writes, just before the release.

## 6. Done (2026-12-21, branch `sm-s3-tidy`, worktree `../sourcedcs-tidy`, not merged)

All four steps are built on `sm-s3-tidy`, cut from `sm-s3` at `c4da3bc6`. Both unit suites pass after each step
(crc-sync 1658, crc-desktop 806). The wire surface is unchanged and protocol 11 is still unshipped, so there is no
bump.

| commit | step |
|---|---|
| `589064e5` | 1. Dead code removed (the carrier code, comm-card, service-token, altitude-band, the flight-plan lookup and its proxy routes); one `geo.js` (bearing, haversine, projection) and one `hashId` |
| `d8518241` | 2. One answer shape. Frequency and FILE are small wires (`frequencies/frequency-wire.js`, `flight-runtime/plans/plan-file-wire.js`); `src/wire/answer.js` and `src/wire/replay.js` (`createAnsweredOnce`) serve every request/answer wire. The skeleton, families, slots, the refusal audit, the mutation log and the instrumentation config are deleted. The client has one table, `refusal-words.js` |
| `a5dc7678` | 3. Facility questions all go to `directory`; `kept-facility.js` and its three helpers are deleted. The frequency joins live in `service-frequencies.js` |
| `8c4a2a38` | 4. The remainder moves into folders by function; `src/efsp/` keeps only the composition and the `efsp-*` frames |

Behaviour that changed on purpose:
- The frequency change's gate is now the session's hats (Primary **or covering**), as on every other wire. It used to
  be Primary only.
- Refusals that crc-sync itself makes are no longer written to an audit file (`efsp-mutations.jsonl`), the same as
  airspace and flight refusals. The old file stays on the volume and nothing writes it.
- Refusal wording on the client is the short `refusal-words.js` style everywhere. The frequency rows, the FILE popup,
  APRT and the refusal line show the server's whole detail (`{ whole: true }`); only a strip line is cut at 60
  characters.
- A throw inside a frequency or FILE change is answered `INTERNAL_ERROR` and is not remembered, so a repeat is tried
  again (the flight wire's rule).

Found, then fixed (human 2026-12-21, option a): a beacon code typed on the flight wire was checked only for
`OCTAL_CODE` and `CODE_IN_USE`, the old allocator's reserved-code check having died with `validateAssignment`. Now a
controller's typed code (a clearance's `code`, a new strip's `beacon`) that the controller never assigns is
`CODE_NOT_ASSIGNED`: 0000, 7400 (5-2-6), 7500 (5-2-5), 7600 (5-2-4) and 7777 (us-special-codes.js `NEVER_ASSIGNED`,
read through `lookups.neverAssignedWhy`). 7700 is assignable (5-2-3 1: to an emergency aircraft not radar identified).
A posted plan is never refused for its code. The synthetic block needs no check: a controller may type an AI
aircraft's code to correlate it (ADR 0142). The allocator's `RESERVED_CODES` is built from the same table plus 7700.

**Merging.** Merge `sm-s3-tidy` into `sm-s3` after `v26-wx` merges. The wx lane is now committed (V26-PLAN-4A, merge
base `9652d1b8`); its code no longer cites ADR 0187 (it uses 0188/0189). Where the two overlap, all small:
- `atis-frequencies.js` → wx moves it to `atis/frequencies.js` and changes it; this branch changed its refusal shape
  (`refused`, `outcomeOf` without `unaudited`). Keep wx's file and path, apply the shape change there, and point
  `frequencies/frequency-wire.js`'s `isAtisKey` require at `../atis/frequencies`.
- `efsp/wire/families/frequency.js`: deleted here; wx only renamed a require in it (above).
- `frequency-send.js`, `service-frequencies.js`: wx changed one comment each; here they live in `frequencies/`.
- `facility/directory.js`: both add members (wx `calmWindEnd`, `atisObservationMin`; here the kept keys). Keep both.
- `ws-hub.js`, `http-routes.js`, `sim-wiring.js`, `state-paths.js`, `proxy-routes.js`: hand-merge; wx's
  `apt-atis-frequency-ack` must carry `refusal: { code, detail }` (as `_setAtisFrequency` does here), and its client
  input words it with `refusalWords`.
- A refusal code wx added to `flight/refusal.js` needs its words in `refusal-words.js`; `flight-ws.test.mjs` fails
  until it has them.

## 7. Rules for the lanes still to come (`v26-par`, `v26-pickups`, and `v26-wx` before it merges)

- A new client message that is a request with an answer gets a small handler: `handles(type)`,
  `async handle(session, msg)`, which returns `answerFrame(ACK, clientMutationId, outcome, head)` (`src/wire/answer.js`),
  with repeats deduplicated by `createAnsweredOnce` (`src/wire/replay.js`). List it in `WsHub#_answerWireFor` (or in
  `efsp/index.js`'s `answerWires`). No framework, no family table. Anything about a flight goes on the flight wire.
- A refusal is `refused(CODE, detail)` / `no(CODE, detail)` (`src/wire/refusals.js`), or the flight's or the
  airspace's own list. A new code joins one of the three lists and gets its words in crc-desktop's
  `panels/flight/refusal-words.js`; `tests/refusal-codes.test.mjs` and `refusal-sentence.test.mjs` fail otherwise.
- A facility question goes to `directory` (`src/facility/directory.js`). If it lacks the answer, add a member there;
  never read a facility file or keep a second view of it.
- On the client, a request with an answer goes through `sendForAnswer` (`efsp-ws.js`) and words its refusal with
  `refusalWords`. Never a raw `sendToSync` with its own id map.
- Nothing new goes into `src/efsp/`: put it in the folder named for what it does.
