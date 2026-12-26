# 0171: Station frequencies live in the SOT

**Status.** Accepted (2026-12-01). [SOURCE-DEFINED]: `docs/wip/DES-SSOT-P05-FREQ.md`, approved by the human on
2026-12-01 (its **(human)** marks: one value per service and no RESET, the SFA pool and the ATIS frequencies join the
table, one frequency table, tactical frequencies deferred, this step before the roles redo). The builder's calls are in
`docs/wip/SSOT-PLAN-P05-FREQ.md` and were refined during the build (branch `ssot-p05-freq`). Phase 5 step 2 of the
SSOT effort (ADR 0170's list). Three rulings the human made after the final review, the same day, bind here: `setAt`
is always wall time (section 1), REMOVE refuses a Position's own service (section 5), and APRT is the only editor of
the ATIS records (sections 5, 6, 7). **Supersedes** [0131](0131-the-controllers-set-station-frequencies-at-run-time-over-the-facility-files.md)
§1 (the runtime table and its state file), §2 (the overlay over shipped defaults), §6's ops and row shape, and RESET
(§3, §7); [0138](0138-controllers-add-and-remove-frequency-rows-and-edit-only-their-own-facilitys-frequencies.md) §1's
op forms, §2 (the `added` rows in the state file) and §4's SET mark. **Amends** 0170 §1 (record domains were admin
only) and [0158](0158-the-radio-is-part-of-crc-desktop-position-radios-and-linked-frequencies.md) §3 (a VHF per
Position by an added row) and §5 (where the ATIS frequencies are kept). Section 9 lists what stands.

**Amended 2026-12-25** (human: a frequency is edited in the FREQUENCIES panel alone, the airport panel only shows it). The ATIS records are set,
added and removed on the frequency wire like every other service no Position works, from a Position of the airport's Facility. The VHF band rule
stands, checked there. `aptAtisFrequencySet`, its ack and `isAtisKey` are gone (wire protocol 16). What sections 5, 6 and 7 say of APRT as the only
editor no longer holds.

## Context

One station frequency had several values. The LTAG tower was 251 in the facility file and 233.95 in prod's
`state/efsp-frequencies.json`, and most of prod's real frequencies (RAPCON, PAR, CD, OPS, the Center, the five carrier
rows) existed only as rows a controller had added at run time. The ATIS frequency was not in the table at all: it sat
in `state/apt-config.json`.

ADR 0131 treated the facility files as defaults and kept the controllers' values beside them. The human chose one
value in one place instead (DES-SSOT §8a): every published service frequency is an SOT record, keyed by its owner and
service as a comm card lists it (`LTAG/TWR`, `CVN-72/MRSHL`). A controller's edit becomes crc-sync's change request.

## Decision

### 1. The SOT domain `frequencies`

- **One item, `all`** (`sot/src/domains/frequencies/`), on `record-ops.ts`: records keyed `<owner>/<service>`,
  put/delete one at a time, read whole sorted by key, events `{op, key}`.
- **The key.** Owner 2 to 12 characters, service 1 to 12, both `A-Z`, `0-9`, `-` (`validate.ts`). The owner is an
  airfield ICAO or a hull id. There is no cross-check against `airfields`: hull ids and the Center's owner (`LTAA`)
  are not airfields.
- **Only published station frequencies**: airfields, ships, the Center, the SFA pool. They are the same for every
  coalition (one `LTAG/TWR`), so `CRCSYNC_COALITION` does not apply to them.
- **A sender sends `{ mhz }` only.** Any other key is 400. `mhz` passes ADR 0131 §4's channel rule, which now lives in
  the SOT (`channel.ts`): 30 to 400 MHz; in 118 to 137 MHz a 25 kHz channel or an 8.33 kHz channel name (within each
  25 kHz block .x00, .x05, .x10, .x15); elsewhere the 25 kHz grid. crc-sync keeps no copy. The client's
  `frequency-state.js` keeps its typing check, held to `channel.ts` by `sot/tests/frequency-channel-parity.test.ts`.
- **The SOT stamps the record** it stores: `{ mhz, setAt, setBy }`. `setBy` is the change's actor name. **`setAt` is
  always wall time** (ISO, `now()`), never the sim's Zulu (human): a published frequency outlives every mission, like
  the plans and bookings whose clock is the wall clock (`sot/src/start.ts`), and mission time is not monotonic across
  missions, so a Zulu stamp could not say which change came last. ADR 0079's mission clock is for EFSP times inside a
  mission. The audit row has both too; the record carries them so the panel's note needs no audit read.
- **Senders: `crc-sync` and `admin`.** crc-sync sends the controllers' changes; `admin` is the human with
  `sot/tools/send.ts`.
- **No uniqueness across services.** Two services may share a frequency (a combined TWR/GND).
- **Tactical frequencies are not here** (human). They are a mission's comm plan (several AICs at once, changed all
  the time, chattermarks, crypto, per coalition) and get their own design. Until then TACTICAL has no frequency rows.

### 2. What `record-ops.ts` gained

ADR 0170 §1's record domains were admin-only upserts. Three options were added, and the four domains of 0170 keep
their behaviour (each only gained its `exists` text):

- **`senders`**: the app ids allowed to send; `admin` when not given.
- **`expect`** on a put: `'absent'` (create only, else 409 `<Thing> already exists`) or `'present'` (change only,
  else 404 `<Thing> not found`). It is checked in `apply`, under the topic's row lock, so it cannot race. A put with
  no `expect` is the upsert it was.
- **`stamp`**: what the SOT adds to a checked record before the write (here `setAt`, `setBy`), with the
  stored shape its own type. `ItemDef.apply` now gets an `ApplyContext` (`{ actor }`) from `submitChange`.

### 3. Who works what: the facility files

The facility files hold no frequency values. `positionFrequencies` is refused at start (named file), and so is the
old SFA pool list with its `mhz` values. Each file names instead (`crc-sync/src/efsp/frequency-config.js`):

- **`frequencyOwners`**: the owners whose services this Facility's controllers may add, change and remove (Incirlik
  `["LTAG"]`, CARRIER `["CVN-72"]`, CENTER `["LTAA"]`, TACTICAL none). An owner is in one Facility at most.
- **`positionServices`**: `{ <Position>: [<key>, ...] }`, the services a Position works, in display order. Each key's
  owner is one of the Facility's owners. No literal service or Position id is in a rule (ADR 0132): what a Position
  works is this config.
- **`singleFrequencyApproach.pool`**: `{ servicePrefix: "LTAG/SFA-", uses: { "1": "INITIAL_CONTACT", "2": "ROTATION",
  "3": "ROTATION", "4": "ROTATION", "5": "SPARE" } }`. Service `<servicePrefix><n>` is Rack `freq-<n>`; a record whose
  number has no `uses` entry is a SPARE. The prefix's owner is one of the Facility's owners, `uses` keeps JO 7610.14A
  para 7-1-5's at least five frequencies with three rotating, and the SFA Bay's Racks are exactly the `uses` numbers.

Each of these stops start-up naming the file when it is wrong. **A `state/efsp-frequencies.json` that still exists
stops start-up too** (strict, ADR 0095): it is no longer read, and the move (section 8) deletes it.

A record whose owner no Facility lists (an admin's row, another airfield's ATIS) is shown read-only under **OTHER**.

### 4. crc-sync follows the SOT and keeps nothing

- **`efsp/service-frequencies.js`** follows `frequencies.all` (`sim/collection-follower.js`, started with the other
  followers by `app/sot-collections.js`). Each answer becomes the frequency overlay `facility-config.js` serves (a
  Position's frequencies are its `positionServices` joined with the records; the SFA pool's Racks, uses and values)
  and the per-Facility rows. `frequency-table.js` and its state file are gone.
- **Only the last answer, in memory.** An answer the sot-client marks `old` (the SOT unreachable) still serves its
  values, every row `OLD`. With no answer there are no rows, no Position has a frequency, and the SFA Racks have
  none. **A Strip is not placed on an SFA Rack with no frequency** (no record for its service, or no answer):
  `CreateStrip`, `MoveStrip`, `TransferStrip` and an Undo onto it are refused `VALIDATION_ERROR` (`<rack> has no
  frequency ...`) before the Strip changes (`Placement#sfaRackRefusal` in `board/placement.js`, the rule
  `sfaRackWithoutFrequency`); a Strip already on that Rack may be
  re-ordered there, and a handoff to PAR off it still records the Rack it left. The SFA Bay's header then shows one
  grey **FREQUENCIES UNAVAILABLE** in place of the frequencies. Nothing is guessed.
- **A row** on the wire: `{ facilityId, kind: 'SERVICE'|'SFA', key, owner, service, mhz, setAt, setBy,
  positions, rackId?, use?, state: 'OK'|'OLD' }`. `positions` are the Positions whose `positionServices` name the key
  (`[]` for a service nobody works, such as ATIS); an SFA row carries its Rack and use. `defaultMhz` and `added` are
  gone. OTHER's rows have `facilityId: null`.
- **On every answer** crc-sync sends `efsp-frequency-delta { facilityId, state, frequencies }` for each Facility (and
  OTHER) whose rows or state changed, and the Facility's Positions again in a board delta. The snapshot carries every
  row (`frequencies`), **`frequencyState`** and **`frequencyOwnersByFacility`** (the ADD line's owners). The SFA Bay
  carries **`poolRackIds`** (the file's Racks), so the client keeps those Racks when they have no record.

### 5. The ops are SOT changes

The wire family `efsp-frequency-mutation` (`wire/families/frequency.js`):

| Op | Sent to the SOT |
|---|---|
| `SetFrequency { key, mhz }` | `put`, `expect: 'present'` |
| `AddFrequency { key, mhz }` | `put`, `expect: 'absent'` |
| `AddFrequency { sfa: true, mhz }` | `put` on the pool's next free `<servicePrefix><n>`, `expect: 'absent'` |
| `RemoveFrequency { key }` | `delete`, never on a Position's own service |

`ResetFrequency` and the old `positionId`/`label`/`rackId` forms are refused.

- **Order of checks:** the gate (Primary at the acting Position, as before); **an ATIS key** (`<ICAO>/ATIS`,
  `<ICAO>/ATIS-VHF`, `atis-frequencies.js`'s `isAtisKey`) is `VALIDATION_ERROR` "set it on the APRT panel" on all three
  ops (section 6); the key's owner in the acting Position's Facility's `frequencyOwners`, else
  **`FACILITY_MISMATCH`** (ADR 0138 §3); then, on an SFA key, the SFA rules (`efsp/sfa-frequencies.js`), which need the
  Board and so stay crc-sync's: UHF 225 to 399.975 MHz, unique within the pool, **`FREQUENCY_IN_USE`** for a change or
  removal under a live flight (ADR 0131 §5), only a SPARE removed (`VALIDATION_ERROR`); last, **a remove of a
  Position's own service** (a key any facility file's `positionServices` names) is `VALIDATION_ERROR` "`<key>` is
  worked by `<Positions>`: only a service no Position works is removed; change its frequency instead" (human). crc-sync
  logs these refusals in the Mutation log as before.
- **Why a Position's own service is not removed.** There is no default and no RESET, so one click on REMOVE beside
  `LTAG/TWR` would leave LC with no radio and the value only in the SOT's audit table. The SFA pool's "only a SPARE"
  rule already said why: a facility's published frequencies change by facility management (the Chart Supplement, the
  LOA), not by a controller clearing a line at the scope. The rule reads config, not a literal id (ADR 0132); a
  service no Position works (an added `CLR`) stays removable. **An admin hand change (`sot/tools/send.ts`) can still
  delete one**: intended, it is how a service is retired after the facility file stops naming it (`infra/RUNBOOK.md`).
- **The SOT decides the rest.** crc-sync sends the change with the controller's id as the actor and acks after the
  SOT answers (`efsp/frequency-send.js`): 200 is ok, with no row (the row comes with the delta); 400 and 409 are
  `VALIDATION_ERROR` with the SOT's detail or text; 404 is `NOT_FOUND`; anything else, or no answer, is the new
  **`SOT_UNAVAILABLE`** (in `REFUSAL_CODES` and the client's wording table: "Frequencies unavailable: not sent.").
  The SOT's audit row is the record of every change.
- **An asynchronous apply.** The wire skeleton (`wire/skeleton.js`) gained `applyAsync`: the round trip answers with
  no ack and a `later` promise that settles with the ack and the broadcast. The replay cache keeps a pending entry, so
  a replayed op waits for the same outcome and is sent once. `ws-hub.js` sends the settled ack while the socket is
  open; the metrics tap records the settled result.
- **An admin hand change skips the SFA rules** (accepted cost, human). When an answer changes or removes an SFA
  frequency a flight is on without a crc-sync op, crc-sync logs one warning naming the Rack and the flights. The
  flight keeps its working frequency (a clearance fact, ADR 0131 §5).

### 6. ATIS

- An airport's ATIS frequencies are the records **`<ICAO>/ATIS`** (UHF) and **`<ICAO>/ATIS-VHF`** (optional)
  (`crc-sync/src/atis-frequencies.js`). `freq` and `vhfFreq` leave `apt-config.json`; a stored one is ignored with one
  warning per load (that file stays forgiving), and `settings.aprtAtisFreq`/`aprtAtisVhfFreq` are deleted on load in
  crc-desktop.
- The APRT panel sends **`aptAtisFrequencySet { icao, band: 'UHF'|'VHF', mhz, requestId }`**; `mhz` a number puts the
  record (no `expect`), `null` (an emptied input) deletes it, a 404 counting as done. It keeps `aptConfigSet`'s gate,
  any connected session, not the Facility rule, like the runway and info letter beside it. **APRT is the only editor**
  (human): the ATIS keys are ATIS everywhere, known by the service name `atis-frequencies.js` already uses. The
  frequency family refuses them (section 5) and the FREQUENCIES panel shows them read-only (section 7), so one record
  has one gate. The VHF one must be in the VHF band (`radio/bands.js`, `atis-frequencies.js`'s `atisBandProblem`),
  checked before the SOT on this path, and the ATIS loop skips, with one warning, a VHF record outside the band (an
  admin hand change). crc-sync answers **`apt-atis-frequency-ack { requestId, ok, reason?, detail? }`**, reasons as
  section 5.
- The `apt-config` message carries `atis: { <ICAO>: { uhf, vhf } }` and `atisState`, and goes out again when an answer
  changes them.
- **`POST /api/atis-transmit` takes `icao`**, never frequencies (a request carrying them is 400): the loop transmits
  on the records. No Position works an ATIS service, so no radio tunes to the loop.

### 7. crc-desktop

- **The FREQUENCIES panel** (`panels/efsp/frequency-panel.js`, `frequency-add-line.js`, `frequency-state.js`) groups
  rows by Facility in file order, then owner; OTHER last and read-only. A row is its service, MHz, who works it (the
  Positions; on an SFA row its Rack and use) and a grey note (who, and when in Zulu: the SOT's wall-clock stamp, with
  no clock mark). There is no SET mark and no RESET. REMOVE is on a row of an own Facility that no Position works, on
  an SFA row a SPARE only; on a Position's own service it is not drawn. **An ATIS row is read-only**: its value is text,
  no SET and no REMOVE (APRT is its editor). Both are hidden, not explained, as another Facility's rows (dark cockpit,
  grey). ADD opens one line: an owner from `frequencyOwners` and a service (`ATIS` and `ATIS-VHF` refused: set on the
  APRT panel), or SFA where the Facility has a pool; then the frequency. The ops go by key.
- **Dark cockpit.** An `OLD` answer greys the values under one grey **OLD** per Facility; no answer is one grey
  **FREQUENCIES UNAVAILABLE** and no ADD, in the panel and in the SFA Bay's header (`sfa-state.js`
  `sfaUnavailableLine`, `bay-views.js`). A refusal stays in its row in amber.
- The delta is the only source of rows; the ack is the outcome only. A delta keeps the SFA Bay in step
  (`sfaBayInStep`: the file's Racks always, every other SFA record a Rack).
- **Radios** find a Position's rows by `positions` (`radio/radio-set.js`, `radio/frequency-picks.js`); the label is
  `<Position> <service>`.
- No frequency is kept in localStorage.

### 8. Moving prod's rows

`sot/tools/import-frequencies.ts --efsp <file> --apt <file> --facility <file> [--resume]` is the one-shot move. It
maps prod's `state/efsp-frequencies.json` (Position rows through a fixed table, `CENTER/CTR/LTFA` to `LTAA/CTR`, a
typo, human), the Incirlik facility file's SFA pool (each Rack the state file's override, else the file's `mhz`; added
SFA Racks after it) and `state/apt-config.json`'s `freq`/`vhfFreq` (to `<ICAO>/ATIS`, `<ICAO>/ATIS-VHF`), and puts each
record as `admin` with `expect: 'absent'`.

- An unmapped row or a value that is not a number stops it before anything is sent (exit 2, naming every one).
- Without `--resume` the item must be empty (exit 2). `--resume` keeps a stored record whose `mhz` equals the files'
  and refuses any other (exit 2, naming the key).
- The first refused put stops it (exit 1, naming the key); at the end it prints `frequencies.all <n>`.
- **The `--facility` file is the running crc-sync's** `/app/config/efsp-facility-incirlik.json`, copied out before the
  release: the new image's file has no `mhz` values. The steps are in `infra/RUNBOOK.md`, "Moving the frequencies".
- The fixtures in `sot/tests/fixtures/frequencies/` have prod's shape and values (19 records). The Playwright harness
  imports them after refdata (`crc-desktop/e2e/helpers/sync-supervisor.js`), so the harness has prod's picture; the
  harness SOT outlives crc-sync's resets, so a spec sets back what it changes.

### 9. What stands

| Source | Stands | Gone |
|---|---|---|
| **0131** | §4 the channel rule (now the SOT's), §5 a change does not rewrite an assignment and `FREQUENCY_IN_USE`, §7 the panel's place and edit in place | §1 the runtime table and `state/efsp-frequencies.json`; §2 the overlay over shipped defaults; §3 RESET and "last write wins" in crc-sync (the SOT's audit holds every change); §6's ops and row shape; §7's SET mark and RESET |
| **0138** | §1 adding and removing at run time, an added SFA frequency a SPARE on the next free number; §3 only the acting Position's Facility (`FACILITY_MISMATCH`), now by `frequencyOwners` | §1's op forms and "a shipped row is reset, never removed" (a service no Position works is removed; a Position's own service and an ATIS record are not; on the SFA pool only a SPARE); §2 the `added` rows in the state file; §4's SET mark and `added` note |
| **0158 §3** | the band derived from the frequency; one radio per band per Position, the first row of the band | a VHF per Position by a second `positionFrequencies` row, or by an AddFrequency at run time: an added service is worked by no Position until the facility file's `positionServices` names it. "Table order" is now `positionServices` order |
| **0158 §5** | the UHF/VHF pair, the loop on both, ownership per frequency | the storage: `apt-config.js` and `settings.aprtAtisFreq` no longer hold them; `/api/atis-transmit` takes `icao`, not `frequencies` |
| **0170 §1** | the record shape, ops and read | "senders `{'admin'}`" for every record domain: a domain may name its senders |

### 10. Module layout

| File | Job |
|---|---|
| `sot/src/domains/frequencies/{domain,validate,channel}.ts` | the item, the key and record check, the channel rule; the stamp |
| `sot/src/domains/record-ops.ts` | `senders`, `expect`, `stamp` |
| `sot/migrations/frequencies/0001_frequencies.sql` | the table |
| `sot/tools/import-frequencies.ts` | the one-shot move |
| `crc-sync/src/efsp/frequency-config.js` | `frequencyOwners`, `positionServices`, the pool; start-up checks; the overlay joins |
| `crc-sync/src/efsp/service-frequencies.js` | follow `frequencies.all`; the rows and the deltas |
| `crc-sync/src/efsp/sfa-frequencies.js` | the SFA rules, the next SFA key, the hand-change warning |
| `crc-sync/src/efsp/frequency-send.js` | the send and the SOT's answer as an ack outcome |
| `crc-sync/src/efsp/wire/families/frequency.js` | the ops, their checks and the change each sends |
| `crc-sync/src/atis-frequencies.js` | the ATIS records, `aptAtisFrequencySet`, `isAtisKey`, the VHF band rule |
| `crc-desktop/app/public/js/panels/efsp/frequency-{panel,add-line,state}.js` | the panel, its add line, the rows in memory |

## Consequences

- **One value per service, with an audit row per change.** A deployed squadron's frequencies are in the SOT's
  database (and its nightly backup), not the `crc-sync-state` volume.
- **No SOT answer means no station frequencies**: one grey line in the panel and in the SFA Bay, Positions with
  none, and no Strip placed on an SFA Rack. An SOT outage keeps the last answer, greyed `OLD`; a crc-sync restart during it starts with none.
- **A change is acked after the SOT answers**, so an edit takes a round trip more than before.
- **A forgotten `state/efsp-frequencies.json` stops crc-sync** at start, naming the file: loud, not silent. The same
  holds on a developer's checkout.
- Wire: the rows' shape, the delta's `state`, the snapshot's two keys, `poolRackIds`, the ops' forms, the ATIS message
  and ack. `npm run wire:record` recorded them; `WIRE_PROTOCOL` stays 9 (unreleased), so one crc-desktop release
  covers phases 3 to 5.
- The next ADR in the SSOT series (phase 5 step 3, airspace definitions) is 0172.
