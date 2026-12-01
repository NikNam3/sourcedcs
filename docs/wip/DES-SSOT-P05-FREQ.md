# DES-SSOT-P05-FREQ: shared data into the SOT, step 2: frequencies

Status: design, approved by the maintainer 2026-12-01. Step 2 of phase 5 (`docs/wip/DES-SSOT-P05.md` §1). Decisions marked **(human)** were made by
the maintainer on 2026-12-01; the three marked **(human, Q wave)** (§4 `setAt`, §5.3 REMOVE, §5.4 ATIS) on the same
day, after the final review. The rest is the designer's call and can be overruled.

Read first: DES-SSOT §4 (the rules) and §8a (frequencies keyed by published service), ADR 0131 (the runtime frequency
table), ADR 0138 (added rows, own Facility only), ADR 0158 §5 (the ATIS UHF/VHF pair), ADR 0170 (record domains).

## 1. Intent

One station frequency has one value in one place. Today the LTAG tower frequency has three (the facility file's 251,
prod's `state/efsp-frequencies.json` 233.95, `docs/atobrief/default_freq` 360.100), and most of prod's real
frequencies exist only as rows a controller added at run time (RAPCON, PAR, CD, OPS, LTFA, the five carrier rows).

So every published service frequency lives in the SOT, keyed by its owner and service (`LTAG/TWR`, `CVN-72/MRSHL`), as
a comm card would list it. A controller's edit in the FREQUENCIES panel becomes crc-sync's change request to the SOT.

## 2. Goals, non-goals, anti-goals

**Goals**
1. **One SOT domain, `frequencies.all`:** a record per service, keyed `<owner>/<service>`, with **one value**
   **(human)**. There is no shipped default under it and no RESET **(human)**.
2. **crc-sync follows it** (a subscription, like flight plans: controllers change it during a mission) and is the
   only app that sends controllers' changes. App `admin` changes any record by hand (`send.ts`).
3. **The facility files hold no frequency values.** A Position names the services it works; the SFA pool names its
   services and their uses.
4. **The SFA pool joins the table (human):** each SFA frequency is a published service (`LTAG/SFA-1` …), so there is
   one frequency table and `state/efsp-frequencies.json` goes.
5. **The ATIS frequency joins the table** (`LTAG/ATIS`, `LTAG/ATIS-VHF`); `apt-config.json` no longer holds a frequency.
6. **Prod's live rows are moved once**, with a rehearsal against a copy of prod.
7. Delete `docs/atobrief/default_freq`.

**Non-goals**
- sourcedcs-web's controller bookings (free text) and atobrief packages (their own inline copy) are not linked.
- The roles redo (`docs/wip/DES-ROLES.md`) is not part of this. **This step goes first (human)**; DES-ROLES §8a gets a
  line saying so and builds on what this step leaves.
- The comm card's empty `frequencies` list (`config/comm-card.json`) is left alone.
- **Tactical frequencies are deferred (human)** and implemented later with their own design: they are a mission's
  comm plan, not published stations (several AICs at once, changed all the time, chattermark procedures, crypto,
  per coalition). Until then the TACTICAL Facility has no frequency rows; prod holds none.
- **One frequency table (human):** crc-desktop's frequency management talks only to the SOT. crc-sync keeps no
  frequency of its own: no Position rows, no SFA pool values, no state file.

**Anti-goals** (a failure even if it works)
- A copy of the frequencies anywhere but the SOT: no crc-sync file of last values, no facility-file defaults, no
  client localStorage (DES-SSOT §8a: the last answer in memory only).
- A guessed frequency when the SOT has no answer.
- A literal service or Position id in a rule (ADR 0132, DES-ROLES): what a Position works is facility-file config.

## 3. Approaches

- **(A) One SOT domain, `frequencies.all` (picked, human).** Record domain on `record-ops.ts`, read whole; crc-sync
  checks the acting Position and Facility, sends the put/delete, acks after the SOT answers, re-reads on every event and
  sends the clients the frequency delta.
- **(B) crc-sync keeps its table and mirrors it to the SOT.** Least change, but two copies: the thing this effort
  removes. Dropped.
- **(C) One item per owner (`frequencies.LTAG`).** A stream per airfield, but SOT items are fixed in code, so a new
  airfield would be a code change (expandability first). Dropped.

## 4. The SOT domain `frequencies`

- **Item `all`**, records keyed `<owner>/<service>`, put/delete one at a time, read whole sorted by key
  (`record-ops.ts`), events `{op, key}`. Senders: apps **`crc-sync` and `admin`** (record-ops domains so far accept
  `admin` only; this one takes a sender list).
- **Owner:** an airfield ICAO or a hull id: 2 to 12 characters of `A-Z`, `0-9`, `-`. **Service:** 1 to 12 characters,
  `A-Z`, `0-9`, `-` (ADR 0138's label rule, upper case). The key is the two joined by `/`. No cross-check against
  `airfields` (hull ids and the Center owner are not airfields) **(designer)**.
- **Only published station frequencies** (airfields, ships, Center, the SFA pool), the same for every coalition (one `LTAG/TWR`).
  Tactical frequencies are not in this domain (§2 non-goals) **(human)**.
- **Record:** `{ mhz, setAt, setBy }`. `mhz` passes ADR 0131 §4's rules (30 to 400 MHz, on a channel: 25 kHz, or an
  8.33 kHz channel name in 118 to 137 MHz). The rule moves into the SOT (`domains/frequencies/channel.ts`); crc-sync
  keeps no copy, and the client's `frequency-state.js` keeps its typing check under a parity test against the SOT
  file. `setAt` and `setBy` (the change's actor name) are written by the SOT, not taken from the sender
  **(designer)**: the audit row already has both; the record carries them so the panel's note needs no audit read.
  **`setAt` is always wall time** (`now()`, ISO), never the sim's Zulu **(human, Q wave)**: a published frequency
  outlives every mission, like a flight plan or a booking, and mission time is not monotonic across missions. There is
  no `setAtClock` and no WALL mark.
- **Add and set are checked inside the transaction** **(designer, builder check)**: `record-ops.ts`'s envelope gains
  an optional `expect: 'absent'|'present'` on a put, refused 409 when the key is or is not there. `AddFrequency` sends
  `absent`, `SetFrequency` `present`, so a Set never recreates a key another controller just removed and an Add never
  overwrites. Other record domains send no `expect` and keep the upsert.
- **No uniqueness rule across services**: two services may share a frequency (a combined TWR/GND in a quiet hour).

## 5. crc-sync

### 5.1 Who works what

- Each facility file loses `positionFrequencies` and gains:
  - `frequencyOwners`: the owners whose services this Facility's controllers may add, change and remove
    (Incirlik `["LTAG"]`, CARRIER `["CVN-72"]`, CENTER `["LTAA"]`; TACTICAL has none);
  - `positionServices`: `{ <Position>: [<key>, …] }`, the services a Position works, in display order. A key here
    must have one of the Facility's owners (start-up check, named file);
  - `singleFrequencyApproach.pool` loses its `mhz` values and becomes `{ servicePrefix: "LTAG/SFA-", uses: { "1":
    "INITIAL_CONTACT", "2": "ROTATION", "3": "ROTATION", "4": "ROTATION", "5": "SPARE" } }`. Service `<prefix><n>` is
    Rack `freq-<n>`; a number with no entry in `uses` is a SPARE. The prefix's owner must be one of the Facility's
    owners (start-up check).
- An owner appears in at most one Facility's `frequencyOwners` (start-up check) **(designer, builder check)**. A
  record whose owner no Facility lists (an admin's `send.ts` row, an ATIS row of another airfield) is shown read-only
  in an **OTHER** group of the panel, with no Facility.
- A service in the SOT that no Position names is still shown in the panel under its owner (§6), but no Position
  monitors it. **No Position works an ATIS service**: the radio derivation (`radio/radio-set.js`, one radio per band
  from a Position's first row in it) never tunes a Position to the ATIS loop.
- The PositionStore, the positions frames and the combination's monitor list read a Position's frequencies as its
  `positionServices` joined with the last answer. With no answer a Position has no frequencies, and the panel says so
  (§6). `facility-config.js`'s frequency overlay goes.

### 5.2 The frequency table

- `frequency-table.js` and its state file go. `efsp/service-frequencies.js` follows `frequencies.all` with
  `collection-follower.js` and turns each answer into the per-Facility rows; `efsp/sfa-frequencies.js` reads the SFA
  pool out of the same answer (Racks, uses, values) for `facility-config.js`'s `getSingleFrequencyApproach`, the SFA
  Bay's `sfaPool` and `rackIds`, and sfa.js's lookups. With no answer the pool's Racks have no frequency: placement on
  an SFA Rack is refused and the SFA Bay shows the grey unavailable line.
- A `state/efsp-frequencies.json` that still exists stops start-up naming the file (strict, ADR 0095). The move (§7)
  deletes it first.

### 5.2a The SFA rules stay crc-sync's

The SOT checks only the channel rule; the SFA rules need the Board, so crc-sync checks them before it sends:

- an SFA frequency is UHF, 225 to 399.975 MHz, and unique within the pool (ADR 0117, 0131 §4);
- a change or removal while a live Strip's flight is on that frequency is refused `FREQUENCY_IN_USE` (ADR 0131 §5);
- only a SPARE service is removed; one with another use is changed, never removed (`VALIDATION_ERROR`), so the pool
  never loses its initial-contact or rotation frequencies;
- ADD on the SFA pool puts `<prefix><n>` with the next free number, `expect: 'absent'` (ADR 0138 §1's SPARE).

**Accepted cost (human):** an admin hand change (`send.ts`) skips these checks. If it changes or removes a frequency a
flight is on, the flight's working frequency stays as cleared (ADR 0131 §5), the Strip stays on its Rack, and
crc-sync logs a warning naming the Rack and the flights. It refuses nothing, because the SOT has already changed.

### 5.3 Ops (wire family `efsp-frequency-mutation`)

| Op | Effect |
|---|---|
| `SetFrequency { key, mhz }` | put on an existing key |
| `AddFrequency { key, mhz }` | put on a key the SOT does not hold; refused if it does |
| `RemoveFrequency { key }` | delete; never a Position's own service (below) |
| `AddFrequency { sfa: true, mhz }` | the next free SFA service of the Facility's pool (§5.2a) |

SFA rows are service rows like the others: `SetFrequency`/`RemoveFrequency` take their `key`. `ResetFrequency` goes.

- **Gate:** Primary at the acting Position (as today). The key's owner must be in the acting Position's Facility's
  `frequencyOwners`, else `FACILITY_MISMATCH` (ADR 0138 §3), audited.
- **An ATIS key is refused** by all three ops (`<ICAO>/ATIS`, `<ICAO>/ATIS-VHF`, `atis-frequencies.js`'s `isAtisKey`):
  `VALIDATION_ERROR` "set it on the APRT panel" (§5.4) **(human, Q wave)**.
- **`RemoveFrequency` refuses a Position's own service** **(human, Q wave)**: any key that any facility file's
  `positionServices` names is `VALIDATION_ERROR` "`<key>` is worked by `<Positions>`: only a service no Position works
  is removed; change its frequency instead", the SFA pool's "only a SPARE is removed" applied to the services. It is
  config, not a literal id (ADR 0132). A service no Position works (an added `CLR`) stays removable. An admin hand
  change (`sot/tools/send.ts`) can still delete one: intended, the way to retire a service is to take it out of the
  facility file and then delete the record.
- **The SOT decides:** crc-sync sends the change with the controller's id as the actor name and acks the controller
  with the SOT's answer: a 400 or 409 becomes `VALIDATION_ERROR` with the SOT's `detail`; no answer becomes
  **`SOT_UNAVAILABLE`** (new code in `REFUSAL_CODES` and the client's wording table). The ack carries no row; the
  row arrives with the delta after the re-read.
- **Delta:** on every answer crc-sync sends `efsp-frequency-delta` for each Facility whose rows changed (that
  Facility's rows, whole, as today). A row: `{ facilityId, kind: 'SERVICE', key, owner, service, mhz, setAt, setBy,
  positions: [<Position>, …], state: 'OK'|'OLD' }`. `ResetFrequency`, `defaultMhz` and `added` go from the service
  rows. Wire change: `npm run wire:record`; `WIRE_PROTOCOL` is still unreleased at 9, so one crc-desktop release
  covers phases 3 to 5.
- The SOT's audit is the record of every change; crc-sync logs a refusal it makes itself (`FACILITY_MISMATCH`,
  `FREQUENCY_IN_USE`, the SFA rules, an ATIS key, a Position's own service) in the Mutation log as today.
- An SFA row also carries `rackId` and `use`.

### 5.4 ATIS

- The APRT panel's two ATIS inputs become the services `<ICAO>/ATIS` (UHF) and `<ICAO>/ATIS-VHF` (optional), set with
  `aptAtisFrequencySet { icao, band, mhz }` (a number puts, null deletes). **They keep today's gate, not the Facility
  rule** **(designer, builder check)**: any connected session may set any airport's ATIS (as `aptConfigSet` allows
  today), like the runway, info letter and manual weather beside them in the same panel.
- **APRT is their only editor** **(human, Q wave)**: the ATIS keys are ATIS everywhere, known by the service name
  (`atis-frequencies.js` already names `ATIS` and `ATIS-VHF`). The frequency family's three ops refuse them (§5.3),
  the FREQUENCIES panel shows them read-only (§6), and its ADD cannot name one. One record, one gate, one editor.
- The VHF band check stays on the APRT panel's VHF input, in crc-sync's APRT handler and in the ATIS loop
  (`atisBandProblem`, ADR 0158 §5); the frequency family no longer needs it. The SOT checks only the channel rule. `freq` and
  `vhfFreq` leave `apt-config.json`; a `state/apt-config.json` that still has them is read with them ignored and a
  warning (that file is forgiving today, and this keeps it so) **(designer)**.
- The ATIS loop's frequencies come from those two records. The ATIS owner rule (ADR 0158 §5) is unchanged.

## 6. crc-desktop

- The FREQUENCIES panel groups rows by Facility, then owner. Each row shows the service, the value and the Positions
  that work it (an SFA row its Rack and use) and a grey note, who set it and when (wall time, in Zulu). SET mark and
  RESET go; the value is set in place, REMOVE and ADD stay. REMOVE shows only on a row no Position works (on an SFA row,
  a SPARE only): a Position's own service is changed, never removed. **An ATIS row is read-only**: its value is text,
  with no SET and no REMOVE (APRT is its editor). Hidden, not explained (dark cockpit, as another Facility's rows). ADD
  opens one line: owner (one of the Facility's `frequencyOwners`) and service (not `ATIS` or `ATIS-VHF`), or SFA where
  the Facility has a pool; then the frequency.
- An `OLD` answer: the values stay, greyed, with one grey **OLD** mark per Facility (dark cockpit). No answer: one grey
  line **FREQUENCIES UNAVAILABLE**, no ADD. A refusal stays in its row in amber, as today.
- The APRT panel's ATIS inputs read and write the two ATIS records.
- No frequency survives in localStorage.

## 7. Moving prod's rows

- A one-shot `sot/tools/import-frequencies.ts <file>` reads a copy of prod's `state/efsp-frequencies.json` and
  `state/apt-config.json`, the shipped Incirlik facility file's SFA pool (prod's file overrides none of it) and a
  mapping in the tool (below), and puts each record as app `admin`. It refuses when the
  item holds a record; `--resume` finishes a stopped run, refusing a stored record that differs (like
  `import-reference.ts`).
- Then the human deletes the server's `state/efsp-frequencies.json` (the RUNBOOK has the command), **before** the
  crc-desktop release lets the new crc-sync through the gate. The new crc-sync stops while the file exists (§5.2), so
  a forgotten step is loud, not silent.
- Rehearsal: the import into a harness SOT from a copy of prod's two files, then the new crc-sync booted on the
  stripped copy (standing rule: check prod state before a release).

| Prod row | Key | MHz |
|---|---|---|
| INCIRLIK GC GND | `LTAG/GND` | 371.35 |
| INCIRLIK LC TWR | `LTAG/TWR` | 233.95 |
| INCIRLIK AP RAPCON | `LTAG/RAPCON` | 362.3 |
| INCIRLIK PAR PAR | `LTAG/PAR` | 282.5 |
| INCIRLIK CD CD | `LTAG/CD` | 372.45 |
| INCIRLIK OPS OPS | `LTAG/OPS` | 323.3 |
| CENTER CTR LTFA (a typo, human) | `LTAA/CTR` | 380.25 |
| CARRIER CV_MARSHAL MRSHL | `CVN-72/MRSHL` | 377.2 |
| CARRIER CV_PRIFLY PFLY | `CVN-72/PFLY` | 307.5 |
| CARRIER CV_APP1 APP1 | `CVN-72/APP1` | 339.5 |
| CARRIER CV_APP2 APP2 | `CVN-72/APP2` | 339.6 |
| CARRIER CV_DEP DEP | `CVN-72/DEP` | 315.5 |
| INCIRLIK SFA freq-1 … freq-5 (shipped) | `LTAG/SFA-1` … `LTAG/SFA-5` | 232.1, 233.1, 234.1, 235.1, 236.1 |
| apt-config LTAG freq | `LTAG/ATIS` | 377.475 |
| apt-config LTAG vhfFreq | `LTAG/ATIS-VHF` | 129.75 |

The shipped facility files' `positionServices` name exactly these keys, so a fresh SOT after the import shows prod's
picture. The prod values are read again on the day of the move, not taken from this table.

## 8. Open for the human

- ~~**The CENTER owner.**~~ Settled: prod's label `LTFA` is a typo, not a service **(human)**. The Center's service is
  `LTAA/CTR` (owner the Ankara FIR, designer's call); the import maps the prod row to it and keeps no `LTFA`.

## 9. Module layout

- sot: `src/domains/frequencies/{domain,validate,channel}.ts`, a migration, tests; `tools/import-frequencies.ts`.
- crc-sync: `src/efsp/service-frequencies.js` (follower and rows), `src/efsp/sfa-frequencies.js` (the pool from the
  answer, the SFA rules), `frequency-table.js` deleted, `facility-config.js`
  (`frequencyOwners`, `positionServices`, start-up checks), `wire/families/frequency.js`, `wire/frames.js`,
  `refusal-codes.js`, `apt-config.js`, the ATIS loop, the four facility files.
- crc-desktop: `panels/efsp/frequency-panel.js`, `frequency-state.js`, `panels/aprt-atis-freqs.js`, `aprt-panel.js`, the
  delta handler, `radio/radio-set.js` and `radio/frequency-picks.js` (both read today's row shape).
- crc-sync's wire skeleton (`wire/skeleton.js`) is synchronous: acking after the SOT answers needs an asynchronous
  apply, idempotency cache included. This is in scope.
- docs: ADR 0171, DES-SSOT §8 status, DES-ROLES §8a, RUNBOOK ("Moving the frequencies"), CLAUDE.md, the handoff.

## 10. Left to the builder

- How `record-ops.ts` takes a sender list.
- Whether the actor name crc-sync sends is the controller id or `<controller>@<Position>`.
- How the delta finds which Facilities changed (diff of the last two answers, or always all).
- Test layout; which goldens re-record (`freeze:update`, committed separately).
