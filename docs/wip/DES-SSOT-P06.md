# DES-SSOT-P06: the website's data into the SOT, identity first

Status: design, 2026-12-09, revised after a builder check and a long-run review. Phase 6 of `docs/wip/DES-SSOT.md`
(§8), widened in conversation with the maintainer. Decisions marked **(human)** were made by the maintainer on
2026-12-09. The rest is the designer's call and can be overruled.
**Step 0 is built** on branch `ssot-p06` (2026-12-15, plan `docs/wip/SSOT-PLAN-P06-S0.md`), not merged or deployed yet.

Read first: DES-SSOT §4 (the rules), ADR 0167 (the SOT), ADR 0169 (records, refusals, `result`), ADR 0170 and
`sot/src/domains/record-ops.ts` (records keyed by name), `sot/src/changes.ts` (the change pipeline).

## 1. Intent

sourcedcs-web keeps its own records in about twenty JSON files under `data/` (prod: the `sourcedcs-web-data` volume),
behind one shared mutable object, `store.state`, that 15 files read and write directly (about 200 places). The
maintainer wants **one database for the whole stack**, and the stack's database is the SOT **(human)**. Identity above
all will be shared (crc-sync and atobrief will want to know who a pilot is), so it moves once, into the SOT, with a
person model that other apps' identifiers can join later.

Two rules of DES-SSOT go **(human)**:
- §1's non-goal "data that only one app uses stays in that app";
- §2's anti-goal "A god service. The SOT holds shared data and its validation, nothing app-specific".

In their place: **the SOT holds all of the stack's records, shared or not. The SOT owns their integrity; each app owns
its per-user permissions and presentation** **(human)** (§5.5). A new ADR says so (§9).

The second aim is the architecture of the website itself: no route touches stored data directly any more (§4, step 0).

## 2. Goals, non-goals, anti-goals

**Goals**
1. Every record sourcedcs-web persists in `data/*.json` lives in an SOT domain; `data/` keeps only files (uploads,
   release installers).
2. **A person has an id of its own** in the SOT; Discord ids, Casdoor subs and later other apps' ids (DCS UCID, SRS
   name) are identities of a person. Every record about a person names the person **(human)**. This replaces
   DES-SSOT §8a's "records keyed by sub stay keyed by sub" and resolves D14 (§6).
3. **References are real foreign keys**, and one change may write in several domains, atomically **(human)** (§5.2).
4. In sourcedcs-web, one data module per collection owns all access to it; `store.state` is gone and a test keeps it
   gone.
5. Grades keep their history **(human)**: the current grade works as today, and every set or removal adds a history row.

**Non-goals**
- crc-sync's `state/`, crc-desktop's local files, shipped config.
- New features on top of the data (a grade-history view, reports, other apps reading identity). The model is ready for
  them; they come later.
- Auth hardening (standing rule). `decodeJWT` does not verify signatures; that stays as it is (§6).
- Converting the web's routes to TypeScript. The SOT side is TypeScript.
- Uploaded images and installers: they stay files in the web's volume.

**Anti-goals (it fails even if it works)**
- **An app talks SQL to the SOT's database**, reads or writes. Apps use the SOT's HTTP API only; the SOT runs the SQL
  (§5.3). A read-only SQL login for the maintainer's reports is a possible later extra, not how apps read.
- **The web keeps a second copy on disk.** The last SOT answer is kept in memory only (DES-SSOT §8a).
- **Identity is guessed from a name**, anywhere, in any step.
- **A rule the database can enforce is hand-written instead**: references, uniqueness, cascades.
- **Personal data outlives its person**: a removed person's records are gone, including from the audit log (§5.4).
- **A route is rewritten twice.** Step 0 makes every route call a data module that already answers in the SOT's
  shape; later steps change only modules.

## 3. Approaches

| | Approach | Trade-off |
|---|---|---|
| A | **SOT domains for every web collection** (chosen **(human)**) | One database, backups, restore, audit, test setup; identity shared-ready. With the SOT down the web shows old data and refuses saves. |
| B | A `web` database beside `sot` in the same Postgres, owned by the web | The web keeps its rules; identity moves a second time when it becomes shared; two data stacks. |
| C | A separate Postgres container for the web | B, plus one more container and backup. |

"One database for the whole source stack is the right call" **(human)**. With one Postgres instance, B's outage
independence was mostly on paper: the SOT down nearly always means Postgres down.

Within A, three choices were reviewed and decided **(human)**: a person id of our own rather than two outside keys
joined one-to-one; real foreign keys and cross-domain changes rather than hand-written two-way rules and two-step sends;
integrity in the SOT, per-user permissions in the app.

## 4. Steps

Each step has its own short plan, ships on its own and leaves the web working. Identity comes before training
**(human)**.

| Step | What moves | SOT domains |
|---|---|---|
| 0 | Nothing. Data modules over the JSON files; route tests; `store.state` removed | none |
| — | The SOT's general mechanisms (§5.2-§5.4), with tests, on an existing domain where one fits | core |
| 1 | Identity and squadrons: persons, identities (Discord members, Casdoor accounts), assignments, squadrons, Discord role mapping, role order | `people`, `squadrons` |
| 2 | Training: tree, grades (+ history), grading requests | `training` |
| 3 | Activity: voice minutes | `activity` |
| 4 | Events, applications | `events`, `applications` |
| 5 | DD175 plans and their settings, controller bookings and booking positions | `flight-plans` (new items), `bookings` (new items) |
| 6 | Gallery; the hero image and dead files removed; `data/` holds only files | `gallery` |

The core step may be folded into step 1's plan; it is listed apart because every later step needs it.

### Step 0: data modules (web only, no behaviour change)

- One module per collection under `sourcedcs-web/records/`: `events.js`, `applications.js`, `squadrons.js`,
  `discord-roles.js`, `role-order.js`, `gallery.js`, `skill-tree.js`, `grades.js`, `grading-requests.js`,
  `accounts.js` (today's pilot registry), `members.js`, `dd175.js`, `dd175-config.js`, `controller-bookings.js`,
  `booking-resources.js`, `voice-activity.js`. No index file and no manager object.
- Each exports **async** functions named for what callers do (`grades.set(pilot, itemId, grade)`,
  `gradingRequests.claim(id, by)`). They answer **in the SOT's shapes from day one**: a read gives
  `{ state, value, asOf, old }` (always `OK` over JSON), a change gives `{ ok, status, error, result }`. Routes turn
  those into HTTP answers and page marks once, here, as `routes/fpl1801.js` does today.
- Rules that span collections move out of the routes into one module function each (`training-rules.js`: grading
  closes requests; `pilot-removal.js`: removing a pilot), so later steps move them into the SOT whole.
- Discord side effects stay in the routes, after the module call returns; a module returns what the route needs for
  them (the requests it closed, with their Discord message ids).
- `store.js` keeps only constants and helpers (`sanitizeStr`, `parseCallsign`, multer); `state` is gone.
- **What the step changed for users** (the plan's "Calls I made"): `/hero-image` is gone (no page used it), and so is
  the old squadron-override migration (it ran only on an empty `members.json`); activity scores are no longer written
  to disk and the backfill script is gone; a failed save answers 500 and changes nothing; a failed registration no
  longer blocks the request. The pages' "old data" marks come with step 1; claiming a request someone else has claimed
  is fixed in step 2.
- **Guard test** `test/no-store-state.test.js`: fails when any file outside `records/` names `store.state`,
  `saveJSON` or a `*_FILE` path.
- **Route tests first.** Most routes have none (events, applications, squadrons, roster, discord-roles, role order,
  gallery, skill tree, grades, grading requests, members, DD175, booking resources, voice persistence, the activity
  job). Each step-0 task writes the tests that pin a collection's routes, then moves the routes onto its module. The
  tests assert HTTP answers, never file contents, so they carry over. From step 1 on they run against **the real SOT
  on PGlite, in process** (the start-up `sot/tools/harness-server.ts` uses), since the rules they pin now live there;
  `test/helpers/fake-sot.js` stays for the unavailable and old-answer cases. The web's test job installs the SOT's
  dependencies.
- Fix while there: tests write the real `data/` (`airspaces-route.test.js` writes `pilot-registry.json`; every
  process that requires `store` rewrites `skill-tree.json`). `DATA_DIR` comes from the environment and the test
  preload points it at the private `TMPDIR`.

### Later steps (the same pattern each time)

1. SOT: the domain (`sot/src/domains/<domain>/`), its migration (`sot/migrations/<domain>/`) with its foreign keys,
   tests, Postgres integration cases for locks and cascades.
2. Web: the step's modules switch from JSON to `sot.js` calls; routes unchanged.
3. Import (§7).
4. Cut-over, in `infra/RUNBOOK.md`, run by the maintainer: deploy the SOT, stop `main-website`, run the import, deploy
   the web. Nobody can save in between because the web is stopped.

**Between steps** some references still point into JSON (step 1's squadrons are named by the JSON training tree and
DD175 config; step 1's persons by JSON grades). Until those move, the web module checks them before it sends a squadron
delete or a person removal, and refuses as the SOT would. Each such check names the step that deletes it, and that
step's plan deletes it.

## 5. The SOT side

### 5.1 Domains and items

Senders and readers per item (§5.4). App `admin` may send every item. Collections whose records users create get
**SOT-assigned ids** in the change's `result`, as DD1801 does. Every record carries a **version** (§5.2).

**`people`** (step 1)

| Item | Key | Record | Notes |
|---|---|---|---|
| `people.persons` | SOT-assigned person id | `name`, `callsign` (admin-editable display values; today's registry name/callsign), `createdAt` | The person. Everything about a person references this id. |
| `people.identities` | `<kind>/<value>`: `discord/<id>`, `casdoor/<sub>`; later `dcs-ucid/…` and others | `person` (FK), `linkedBy: 'login' \| 'admin' \| 'sync' \| 'import'`, kind facts | One identity belongs to one person; a person has any number of identities of any kind. |
| `people.assignments` | person | `squadronOverride?` (FK), `roleOverride?`, `vacations[]` | Admin edits. Separate from the Discord facts so a roster sync never overwrites an admin's change. |

- **Discord identity facts** are stored as Discord gives them: `nick`, `username`, `globalName`, `roleIds[]`,
  `leftAt?` (set when the member is no longer in the guild, cleared when back). `callsign` (parsed from the nick),
  `autoSquadron`, `autoRole` and `matched` are **worked out when read**, from the facts and the role mapping, so a
  mapping edit applies at once. `lastSeen` is not kept (nothing reads it).
- **Casdoor identity facts**: `name` from the token, `registeredAt`.
- **Roster sync** is op `sync` on `people.identities` with the guild's member list. The SOT compares it with the stored
  Discord identities, creates a person for each new member, records `leftAt` for those gone, and writes and audits
  only the difference.
- **Ops on persons**: `merge` (two persons are one human: moves identities and re-points every reference, §5.2;
  refuses with a list when both hold a record the other would collide with, e.g. a grade for the same item),
  `detach` (an identity becomes its own new person; records stay), `remove` (§5.2, cascades).

**`squadrons`** (step 1)

| Item | Key | Record |
|---|---|---|
| `squadrons.all` | squadron id | `designator`, `name`, `airframe`, `tags[]`, `shortDesc`, `fullDesc`, `image` |
| `squadrons.discord-roles` | Discord **role id** | `squadron?` (FK), `role?` (at least one), `roleName` (for display) |
| `squadrons.role-order` | singleton | `labels[]` (≤ 32) |

- References to a squadron are foreign keys: a put naming an unknown squadron is a 404, a delete of a named squadron a
  409. A squadron **rename** is an op (`ON UPDATE CASCADE`), so ids are not frozen.
- The mapping moves from role name to role id. The import resolves today's names to ids through Discord once; a name
  no role has is listed for the maintainer.

**`training`** (step 2)

| Item | Key | Record |
|---|---|---|
| `training.tree` | singleton | the v2 document, `{ version: 2, tree }`, checked by `validateTree` |
| `training.grades` | `<person>/<itemId>` | `grade`, `notes`, `gradedAt`, `gradedBy` (person) |
| `training.requests` | SOT-assigned id | `pilot` (person), `moduleId?`, `moduleTitle?`, `requestedAt`, `status`, `claimedBy?` (person), `discordMessageId?` |

- **Tree references**: a tree put rewrites a side table `training.tree_squadrons(node, squadron)` with real foreign keys,
  in the same transaction.
- **History**: a grade put or delete also inserts into `training.grade_history` (a table, not an item; nothing reads it
  yet): person, item, grade or `removed`, notes, grader, time. Kept as long as the person exists **(human)**; it
  cascades with the person.
- **Grading closes requests** (today `routes/skill-tree.js:70-95`): a grade put that makes its module fully graded
  deletes the pilot's open or claimed requests for that module (or with no module) in the same change, and answers
  them in the `result` so the web deletes their Discord messages. The grades item declares that it writes
  `training.requests` (§5.2).
- **State changes** are the SOT's: one active request per pilot (409); a request is claimed only while `open` and
  unclaimed only while `claimed` (today a second claim silently overwrites the first). **Who** may claim or unclaim
  (skill admins; only the claimant unclaims) is the web's check (§5.5), sent with the version it read.
- Names are not stored next to ids: graders, claimants and pilots are persons, resolved to names when read. Imported
  grades whose grader has no person keep the old string as `gradedByName`.
- The tree check (`public/js/skills-core.js` `validateTree`) moves to a small package `skill-tree-core/` (CommonJS, no
  dependencies), a `file:` dependency of the web and the SOT, served to the browser as today. The SOT is the check that
  counts; the browser's copy only helps the editor, so a deploy gap between the two images can make the editor accept
  what the SOT then refuses, never the reverse.

**`activity`** (step 3)

- One table, `activity.voice_minutes(person, hour_start timestamptz, minutes int)`, primary key `(person, hour_start)`.
  Day totals, the 05:00 UTC squadron day, the hour overview and ranges are SQL in the item's reads (§5.3), so the day
  boundary is a read parameter, never part of a stored key.
- Op `checkpoint` carries **increments** (minutes per person and hour) and is sent with an idempotency key (§5.2): the
  SOT adds them (`on conflict do update set minutes = minutes + excluded.minutes`); a retry adds nothing. The web sends
  Discord ids; the SOT resolves them to persons in the change, creating a person for an unknown one (cross-domain
  write, declared).
- `activity.voice-state` keyed by person: `lastCallEnd`. `inCallSince` is live state in the web's memory.
- **SOT unreachable**: the web keeps unsent checkpoints in memory (24 hours of them at most, oldest dropped first with a
  log line) and resends them in order. They are lost only if the web restarts before the SOT is back (no disk copy).
- **Retention**: hours older than 370 days are deleted hourly by app `sot`, as plan expiry does.
- **Scores are not stored**: they are derived from minutes and vacations. The web computes them in memory once a day and
  after a vacation edit. `activity-scores.json` (its `rows` never read) is not moved.

**`events`** (step 4): `events.all`, SOT-assigned id; record as today plus `discordEventId?`, **unique** (two
overlapping syncs cannot create one Discord event twice). The update op names the fields it may change. The sync sends
only changed events.

**`applications`** (step 4): `applications.all`, SOT-assigned id; created without login (the web's rate limit stays);
written only when the Discord post is off or fails, as today.

**`flight-plans`** (step 5): next to `dd1801`: `flight-plans.dd175` (SOT-assigned id, record as today, `submittedBy`
person, base-ops approval with `approvedBy` person) and `flight-plans.config` (singleton: `controllerSquadron` FK,
`notifyChannelId`; DD1801's notices read it too). DD175 plans do not expire.

**`bookings`** (step 5): next to `airspace`:
- `bookings.positions`, keyed by the position's **`frequencies.all` key** (`<owner>/<service>`, FK), record `name`: the
  bookable controller positions. The MHz is read from `frequencies.all`, never copied (ADR 0171, DES-SSOT §8a).
- `bookings.controller`, SOT-assigned id, `position` (FK), `bookedBy` person, start and end; overlapping windows on one
  position refuse (409, a Postgres exclusion constraint).
- `bookings.config` (singleton): `notifyChannelId`.
- A position removed while it has bookings cascades them (today's behaviour) and answers them so the web posts the
  cancellations it never posted before.
- The retired range resources and range bookings are not moved (a barely used proof of concept, maintainer,
  2026-11-30), nor the legacy `airspace` entries in `bookings.json`.

**`gallery`** (step 6): `gallery.all`, key a stable id (today the array index), `order`, `src`, `alt`, `caption`. Image
files stay in the web's volume. `hero-image.json` is not moved (no page reads it); its routes go.

**Records naming a removed person.** Grades, history, requests, assignments, identities, activity: cascade. DD175 plans
and controller bookings keep the record and lose the person (`ON DELETE SET NULL`, shown as "removed pilot").

### 5.2 Changes: versions, foreign keys, several items, idempotency

1. **Every record has a version** (a counter column, returned with the record). A put or delete may carry
   `expect: { version }`; a mismatch is a 409. `expect: 'absent' | 'present'` stay. The web sends the version it read
   for every edit of an existing record, so two admins can't silently overwrite each other (today the web changes fields
   in memory, so this is no regression).
2. **Foreign keys.** Record tables keep `record-ops.ts`'s shape and add generated or plain columns for references with
   `REFERENCES … ON DELETE RESTRICT | CASCADE | SET NULL` as the domain says. The pipeline maps Postgres's
   `23503` (foreign key) to the domain's 404 (put) or 409 (delete), and `23505`/`23P01` (unique, exclusion) to 409,
   naming the constraint. Hand-written reference rules are not written.
3. **A change may write several items, in any domain.** An `ItemDef` declares the topics its ops may write
   (`writes`). Before `apply`, the pipeline locks every declared topic row **in sorted order**, so two changes can
   never deadlock; `apply` returns events per topic, each with its topic's next seq, all in one transaction. A
   Postgres integration test races a person removal against a login link.
4. **Person removal and merge are generic.** `people.persons` `remove` deletes the person and lets the foreign keys
   cascade or null; `merge` re-points every column that references `people.persons` (found from the catalogue's
   foreign keys, so a new domain needs no change here) and then removes the emptied person. Both declare that they write
   every topic whose table references persons; the registry checks that list against the catalogue at start-up.
5. **Idempotency key.** `POST /v1/<domain>/<item>` accepts an `Idempotency-Key` header. The SOT stores the key with
   the change's seq and result for 7 days; a repeat answers the stored result and writes nothing. `sot-client`'s `send`
   creates one per call and reuses it on its own retry; the web passes it through when it retries a timed-out save.
   A create whose answer timed out can therefore not create twice.
6. **Batch ops** (roster `sync`, activity `checkpoint`) are ordinary ops with a list body: all checked, all or none.

### 5.3 Reads

- Every item answers `GET /v1/<domain>/<item>`: the whole item, sorted by key. That stays for small items.
- An item may declare **named query parameters** that its domain turns into SQL; unknown parameters are a 400 and the
  answer is an ordinary `Answer`. Growing items read through them: one person's grades, requests and plans; activity
  by person, range and grouping (`day`, with the day boundary, or `hour`); identities by `kind/value` (login resolves a
  sub to a person this way).
- `sot-client`'s `get` takes the parameters; its last-answer memory is bounded (least recently used goes first).
- Reads are ordinary requests; nothing here is live, so nothing subscribes.

### 5.4 Readers and audit

- **Readers per item**, beside senders: `GET` refuses (403) an app that is not a reader. The web reads its items; the
  `people` items are readable by `crc-sync` and `atobrief` only when a later design says what they need.
  Applications, grades and activity are the web's alone.
- **Audit per domain.** Every change still gets an audit row with app, actor and item. A domain sets whether the row
  keeps the full body or only `{op, key}` and a body hash: `activity` and `applications` keep only the envelope.
  Audit rows name the person they concern (a column); removing a person deletes the audit rows naming them in the same
  change. Activity's audit rows follow its 370-day retention.

### 5.5 Who owns which rule

- **The SOT**: shapes, uniqueness, references, all-or-nothing changes, state changes (open → claimed → done),
  retention.
- **The app**: who may do it (owner, skill admin, booking admin, controller), what a page shows, the Discord messages.
  The app checks permission, then sends with the version it read; the SOT refuses if the record changed meanwhile.
  `X-SOT-Actor` names the user for the audit, never for a permission decision in the SOT.

## 6. Identity (D14), step 1

- **Login**: members log in "mostly through Discord, but it's a mix" **(human)**.
- **At the token exchange** (`POST /api/auth/token`; `requireAuth` retries until it succeeds, remembering confirmed
  subs in memory): the web reads the person for `casdoor/<sub>` (§5.3).
  - Known: done.
  - Unknown, and the token carries a Discord id: the `casdoor/<sub>` identity is added to the person of
    `discord/<id>`, creating that Discord identity (and person) if the roster sync has not seen the member yet, so a
    new recruit is linked at once. `linkedBy: 'login'`.
  - Unknown, no Discord id in the token: a new person with only the Casdoor identity. An admin merges it with the
    member's person when they are the same human (today's "casdoor link", now `merge`).
  - Casdoor's `JWT` token format carries every user field, among them the Discord provider's id. **Check first, on
    prod, before building:** decode a token from a Discord login and confirm the claim and its name. If it is not
    there, the application's token format or token fields need a Casdoor setting, which the maintainer makes.
- **No guessing anywhere.** Removed: `findRosterEntry`'s and `findLinkedPilot`'s name matching
  (`discord-client.js:295-352`), `fpUserSquadron`'s (`fp-shared.js:20-28`), the legacy squadron-override migration
  (`server.js:59-81`) and `pilot-squadron-overrides.json`. A person with no Discord identity shows "not linked".
  `fpIsControllerUser` reads the squadron through the person.
- **Removing a pilot** in the skills admin (today `DELETE /skill-pilots/:sub`, which deletes the registry entry, the
  grades and the requests) becomes one change: the Casdoor identity is removed, the person's training records are
  removed with it, and the person is removed when no identity is left.
- **Unverified tokens.** The web does not check token signatures (out of scope, standing rule). A forged token could
  claim someone's Discord id and be linked; today a forged name gets the same through the name guess, so this is no
  worse. Noted in the feature map, not fixed here.

## 7. Import

- `sot/tools/import-web.ts <step> <data-dir>` runs **inside the sot container, in process**, through the change
  pipeline as app `admin` with an import flag that the HTTP API never accepts: only the import may give ids and
  stamps. It refuses when a target item holds a record; `--resume` as `import-reference.ts`. The web's volume is
  mounted read-only for it.
- `--check` first: a dry run that writes nothing and lists everything below.
- **Identity**: one person per `members.json` member (with its Discord identity), plus one per `pilot-registry.json`
  sub, merged where an admin link (`casdoorSub`) exists. `--propose-links` lists the members the name guess matches
  today and no link covers; the maintainer confirms which are the same human, and only those are merged. A link to a
  sub no longer in the registry is dropped and listed.
- **Broken references** in prod data (nothing checked them): grades or requests for a sub with no account get a person
  marked `origin: 'import'` (named from the request if any, else the sub), listed, so no grade is lost; a squadron id no
  squadron has (in an override, a role mapping, the DD175 config, a tree node) refuses the import and is listed for the
  maintainer to create or correct; a Discord role name no role has, and a booking frequency matching no
  `frequencies.all` key or several, likewise.
- Ids: SOT-assigned sequences start above the highest imported id; applications' millisecond ids are replaced by new
  ids (nothing references them).
- After its step, a JSON file is not read any more; step 6 deletes them.

## 8. Constraints

- The "Constraints for phase 5+" in `docs/wip/SSOT-HANDOFF.md` hold, except "a change writes one item", which §5.2
  replaces.
- No god files: every domain in its own folder, one file per op where an op has rules; the web's modules one per
  collection, split before ~300 lines.
- The web's routes stay plain JS; the SOT side is TypeScript like the rest of the SOT.
- Prod cut-over commands are run by the maintainer; deploys wait for the maintainer's approval.
- `sot-backup` and the off-site backup dump the whole `sot` database: nothing to add.

## 9. Left to the builder

- Exact op names, record field names (camelCase in the SOT; the web's API keeps its snake_case where pages read it),
  the person id's form.
- How each page shows an old or unavailable answer, following the DD1801 pages.
- Batch sizes, the least-recently-used bound, the idempotency table's cleanup.
- Whether the core step is its own plan or the start of step 1's, and whether a plan splits into lanes.

## 10. Documents

- New ADR **0179** (0175-0178 are taken or planned on other branches), "The SOT holds all of the stack's records": it removes
  DES-SSOT §1's non-goal and §2's god-service anti-goal, sets the ownership line of §5.5, and records the person model
  and foreign keys. Then a short ADR per step where a domain's rules are worth recording.
- `CLAUDE.md`'s sourcedcs-web and sot paragraphs, `SSOT-HANDOFF.md`, `infra/RUNBOOK.md` (each cut-over), per step.
