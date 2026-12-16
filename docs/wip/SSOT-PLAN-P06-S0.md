# SSOT phase 6, step 0: the website's data modules

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** every record sourcedcs-web stores is read and changed through one module per collection in
`sourcedcs-web/records/`, `store.state` is gone, and every route has a test; the website behaves as before.

**Architecture:** the modules still keep their JSON files, but answer asynchronously in the SOT's shapes, so steps 1-6
swap JSON for SOT calls inside a module and touch no route. Each task first pins a collection's routes with HTTP tests
on today's code, then moves the routes onto the module.

**Tech Stack:** Node 22, CommonJS, Express 4, `node --test`. No new dependency.

**Spec:** `docs/wip/DES-SSOT-P06.md` §4 "Step 0" (read §5.5 and §6 too: what the later steps expect).

## Global Constraints

- **Where:** branch `ssot-p06`, worktree `../sourcedcs-ssot-p06`. Nothing is pushed. One commit per task, ending with
  the session's attribution line. `sot/`, `sot-client/`, crc-sync and crc-desktop are not touched.
- **Tests:** `cd sourcedcs-web && nice -n 19 npm test -- test/<file>`; the whole suite (163 pass today, about 1 s) at
  each commit.
- **Same HTTP answers:** paths, statuses, bodies and error texts stay, except where "Calls I made" says otherwise.
- **A read** resolves to `{ state: 'OK', value, asOf, old }` or `{ state: 'NONE', reason }`; **a change** to
  `{ ok: true, result }` or `{ ok: false, status, error }`. A record that does not exist is `value: null` in a read and
  404 in a change. A value has the shape the web's API serves today (snake_case included).
- **A module hands out copies**, never its stored object.
- **No `await` between a module's read of its file and its `put`.** Read other modules first, then read, check and
  put in one go. Otherwise two requests overwrite each other, which today's synchronous routes cannot do.
- **A collection moves whole:** the task that moves it moves every user of it and deletes its `store.state` property
  and `*_FILE` constant. Two memories of one file would overwrite each other.
- **Every async handler is wrapped in `route()`.** Express 4 does not catch a rejected handler: it ends the process.
- **Who may do it stays in the route** (owner, admin, controller, claimant); whether the data allows it is the module's.
  Discord messages stay in the routes, after the module has answered.
- No index file, no manager object, files under about 300 lines.

## Review Focus

1. **A missing `await` on a permission check.** `if (!isController(req))` on a promise is never true, so every member
   would see and delete everyone's plans. Expected: a plain member gets only their own plans and a 403. Task 6.
2. **Prod's old records:** members with `role` but no `autoRole` or `vacations`, a v1 skill tree, `bookings.json` with
   old `airspace` entries. Expected: served as today, and unknown entries survive a save. Tasks 4, 6, 8.
3. **The disk is full or read-only.** Expected: 500 with the reason, the old value stays visible, the process stays up.
   Tasks 1, 3.
4. **Two members book the same position at the same moment.** Expected: one 201, one 409. Task 8.
5. **A roster refresh overlaps an admin's squadron or vacation edit.** Expected: the edit survives. Task 6.

## File structure

| File | Job |
|---|---|
| `records/json-store.js` | one JSON file: load on first use, save, next id (goes in step 6) |
| `records/answers.js` | builds the read and change answers |
| `records/<collection>.js` | the 16 modules of the design's step 0 list |
| `records/training-rules.js` | grading an item closes the pilot's requests |
| `records/pilot-removal.js` | removing a pilot with their grades and requests |
| `records/booking-rules.js` | removing a position or range with its bookings |
| `http-answers.js` | an answer becomes an HTTP reply; `route()` |
| `member-facts.js` | pure functions on a member (squadron, role, status, account match), out of `discord-client.js` |
| `squadron-day.js` | `localDateKey(ms)`, the 05:00 UTC day, out of `discord-gateway.js` |
| `voice-calls.js` | who is in a call since when, out of `discord-gateway.js`, which keeps the socket |
| `test/helpers/boot.js` | the route-test harness |
| `test/no-store-state.test.js` | the guard |

`store.js` keeps the paths of `data/`, `uploads/` and `releases/`, both multer uploads, `sanitizeStr`, `parseCallsign`,
`VALID_GRADES`, `ROLE_LABELS`, the cache times and the external links.

---

### Task 1: Foundations

**Files:**
- Create: `records/json-store.js`, `records/answers.js`, `http-answers.js`, `test/helpers/boot.js`,
  `test/json-store.test.js`, `test/http-answers.test.js`, `test/no-store-state.test.js`
- Modify: `store.js:17`, `scripts/isolate-test-env.mjs`

**Interfaces (produces):**
- `openJson(fileName, fallback, { upgrade } = {})` → `{ get(), put(next, { keep } = {}), nextId() }`.
  - `get()` loads on first use and returns the live value, for modules only. `upgrade(raw)` runs on load, in memory;
    nothing is written at load.
  - `put` calls `jsonFile.saveJSON` (through the module object, so a test can break it), then replaces the value. It
    returns `null`, or `refused(500, err.message)` with the old value kept. With `keep: true` the new value stays
    although the save failed.
  - `nextId()` is highest id + 1 at load, then counts up: an id deleted in this run is not given again.
- `ok(value)`, `done(result)`, `refused(status, error)`. `ok` and `done` use `structuredClone`; `asOf` is now, `old`
  is `false`.
- `route(fn)`: the handler with rejections passed to `next`.
- `take(res, answer, what, { fresh } = {})`: the value. Not OK, or `old` with `fresh: true`: sends 503
  `{ error: what + ' unavailable' }` and returns `undefined`. An old value sets the header `X-SOT-As-Of` (atobrief's
  name). `fresh` is for the read a change is checked against, as `routes/fpl1801.js` DELETE does.
- `refuse(res, sent, what)`: 400, 404, 409 and 500 pass with `detail ?? error`; anything else is logged and sent as 503.
- `boot({ files = {}, routers, env = {}, sot })` → `{ call(method, path, token, body), req(name), stop() }`, plus
  `tokens` and `jwt` (moved from `helpers-routes.js`). It empties `DATA_DIR` of `*.json`, writes `files`, sets `env`,
  **drops the website's own modules from `require.cache`** (not `node_modules`, not `test/`), then mounts
  `routes/<router>` under `/api` with `express.json()` and `server.js`'s JSON error handler. So it works on today's
  `store.js` and on the modules alike, and each boot has fresh rate limiters. `req('discord-client')` gives this boot's
  module, and `sot` is set as its SOT client. A test requires an app module only through `req`, or after `boot`.

- [ ] **Step 1: Write the failing tests**

```js
test('a failed save keeps the old value and refuses with the reason', () => {
  const f = openJson('x.json', { a: 1 });
  f.get();
  const real = jsonFile.saveJSON;
  jsonFile.saveJSON = () => { throw new Error('disk full'); };
  try { assert.deepEqual(f.put({ a: 2 }), { ok: false, status: 500, error: 'disk full' }); }
  finally { jsonFile.saveJSON = real; }
  assert.deepEqual(f.get(), { a: 1 });
});
test('route(): a rejected handler answers 500 through the error handler', async () => { /* 500, {error: 'boom'} */ });
```

  Also: `keep` keeps the new value after a failed save; `nextId` after a file with ids 3 and 7 gives 8, then 9; loading
  writes nothing (`fs.existsSync` stays false); changing the value of an `ok()` answer does not change the stored one;
  `take` on OK, old, old with `fresh`, and NONE; `refuse` on 409 (passes), 0 and 403 (503).

  The guard scans every `.js` outside `node_modules`, `public`, `test`, `records` and `json-file.js` for
  `/store\.state|saveJSON|_FILE\b/` and for a require of `records/json-store`. Files not moved yet are in `PENDING`
  (today: `store.js`, `server.js`, `auth.js`, `fp-shared.js`, `booking-notices.js`, `discord-client.js`,
  `discord-gateway.js`, `activity-daily-job.js`, `scripts/backfill-activity-scores.js` and twelve files in `routes/`).
  It also fails when a `PENDING` file no longer needs to be there.

- [ ] **Step 2: Run them.** Expected: FAIL, modules not found.
- [ ] **Step 3: Implement.** `store.js`: `DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data')`. The preload
  sets `DATA_DIR` to a new `mkdtemp` directory under `TMPDIR` **in every process**, outside its first-process `if`:
  test files run in parallel and must not share one.
- [ ] **Step 4: Run the whole suite.** Expected: PASS. Then `rm -f data/*.json` in the worktree, run it again: `data/` holds no JSON.
- [ ] **Step 5: Commit** `test(web): route-test harness, private data dir; feat(web): the data modules' base`

### Task 2: Events and applications

**Files:**
- Create: `records/events.js`, `records/applications.js`, `test/events-route.test.js`, `test/applications-route.test.js`
- Modify: `routes/events.js`, `routes/applications.js`, `store.js`, the guard's `PENDING`

**Interfaces (produces):**
- events: `list()`, `create(fields)`, `update(id, patch)`, `remove(id)`, `sync(discordEvents)` with
  `[{ discordEventId, name, status, date, map, description }]` (missing facts `null`), result `{ created, updated }`
- applications: `list()`, `add(application)`

- [ ] **Step 1: Pin today's routes** (these pass before the move).
  - `GET /events` gives the stored list. POST as admin: 201, next id, `status: 'planned'`, `filledSlots: 0`,
    `airframes: 'F-16C'` stored as `['F-16C']`; without `date` 400 `name, type and date are required`; no login 401;
    member 403.
  - PUT merges the body and keeps the id; DELETE gives `{ ok: true }`; both 404 `Event not found`. Deleting the newest
    event and creating one gives a new id, not the deleted one.
  - Sync, with `env: { DISCORD_BOT_TOKEN: 't', DISCORD_GUILD_ID: 'g' }` and `auth.rawRequest` replaced: a new Discord
    event is added with `type: 'campaign'` and status 1, 2, 3, 4 as planned, active, complete, cancelled; the same
    answer again adds nothing; a changed name updates it and keeps a hand-set `slots`; a Discord error leaves the list
    and answers 200.
  - `POST /apply` without a channel: 201 and listed for the admin; callsign of 33 characters 400; with
    `APPLY_CHANNEL_ID` and a failing Discord post it is listed all the same (poll the list); with a working post it is
    not listed.
- [ ] **Step 2: Run them.** Expected: PASS on today's code. A failure means the test is wrong, not the route.
- [ ] **Step 3: Write the modules and move the routes.** `sync` takes the whole Discord answer in one change. The
  "update only if status or name differ" rule and today's defaults (`'Discord Event'`, now) go into `sync`. The
  fallback `add` inside `/apply`'s Discord `.catch` has its own `.catch` that logs: nobody awaits it.
- [ ] **Step 4: Run both files and the guard.** Expected: PASS with both routes out of `PENDING`.
- [ ] **Step 5: Commit** `refactor(web): events and applications behind data modules`

### Task 3: Squadrons, role order, gallery

**Files:**
- Create: `records/squadrons.js`, `records/role-order.js`, `records/gallery.js`, `test/squadrons-route.test.js`,
  `test/role-order-route.test.js`, `test/gallery-route.test.js`
- Modify: `routes/squadrons.js`, `routes/roster.js` (role order only), `routes/gallery.js`, `store.js`, `PENDING`

**Interfaces (produces):**
- squadrons: `list()`, `get(id)`, `create(squadron)`, `update(id, patch)`, `remove(id)`
- role-order: `get()`, `replace(labels)`; owns `DEFAULT_ROLE_SORT_ORDER`
- gallery: `list()`, `replace(items)`, `removeAt(index)` with the removed item as result; owns `DEFAULT_GALLERY`

- [ ] **Step 1: Pin today's routes.**
  - Squadrons: list and single are public; unknown 404 `Squadron not found`; POST 201, duplicate id 409
    `Squadron ID already exists`, missing name 400; PUT changes only the seven allowed fields (an `id` in the body is
    ignored); DELETE, then 404.
  - Role order: the default six without a file; PUT trims and drops empty labels; 33 entries 400.
  - Gallery: the default six without a file; PUT keeps `src`, `alt`, `caption` only; 101 items 400; DELETE of index 9
    in a list of 2 is 400 `Invalid index`; deleting `/gallery-uploads/a.png` removes that file from `UPLOADS_DIR`,
    deleting `gallery/shot-01.svg` removes none.
- [ ] **Step 2: Run them.** Expected: PASS on today's code.
- [ ] **Step 3: Write the modules and move the routes.** A failed gallery or role-order save keeps its own text
  (`Failed to save gallery: …`, `Failed to save role sort order: …`), added by the route. Remove the three
  `/hero-image` routes, `heroImage`, `HERO_FILE` and `DEFAULT_HERO`: no page reads them.
- [ ] **Step 4: Add the failed-save test:** `h.req('json-file').saveJSON` throws `disk full` → `PUT /squadrons/:id`
  answers 500 `disk full`, the next GET shows the old name.
- [ ] **Step 5: Run the files and the guard.** Expected: PASS.
- [ ] **Step 6: Commit** `refactor(web): squadrons, role order and gallery behind data modules`

### Task 4: Training

**Files:**
- Create: `records/skill-tree.js`, `records/grades.js`, `records/grading-requests.js`, `records/training-rules.js`,
  `test/skill-tree-route.test.js`, `test/grades-route.test.js`, `test/grading-requests-route.test.js`
- Modify: `routes/skill-tree.js`, `routes/grading-requests.js`, `routes/members.js` (`DELETE /skill-pilots/:sub`),
  `store.js`, `test/store.test.js`, `PENDING`

**Interfaces (produces):**
- skill-tree: `get()`, `replace(tree)` (runs `skillsCore.validateTree`, refuses 400 with its text); exports
  `normalizeSkillTree`, moved from `store.js` with its tests, and uses it as `upgrade`
- grades: `all()` (`{ [pilot]: { [itemId]: grade } }`), `forPilot(pilot)`,
  `set(pilot, itemId, { grade, notes, gradedBy })`, `remove(pilot, itemId)`, `removePilot(pilot)`
- grading-requests: `list()`, `forPilot(pilot)`, `get(id)`, `create({ pilot_id, pilot_name, pilot_callsign, module_id,
  module_title })`, `setMessageId(id, messageId)`, `claim(id, { sub, name })`, `unclaim(id)`, `remove(id)`,
  `closeFor(pilot, moduleId)` with the closed requests as result, `removePilot(pilot)`
- training-rules: `setGrade(pilot, itemId, { grade, notes, gradedBy })`, result `{ grade, closed }`

- [ ] **Step 1: Pin today's routes.**
  - Tree: GET is public; a v1 file (`{ categories: [...] }`) is served as `version: 2`; PUT of an invalid tree is 400
    with `validateTree`'s text; a member gets 403.
  - Grades: an admin gets every pilot, a member `{ [sub]: … }` with only their own; PUT `X` 400
    `grade must be one of U, F, G, E`; PUT stores `graded_by` and cuts notes at 500; DELETE of a missing one 404.
  - Grading closes requests: in a module with items `a` and `b`, grading `a` leaves the request and grading `b` removes
    it; a request without a module also goes; another pilot's request stays. With a bot token, grading channel and
    message id, `discordDelete` is called once with that message's path.
  - Requests: POST 201 `open`; a second 409 `You already have an open grading request (id 1)`; claim sets `claimed_by`
    and `claimed_by_name`; unclaim by another admin 403, of an open one 400 `Request is not currently claimed`; a member
    deletes only their own (403 otherwise). With a working Discord post the 201 carries `discord_message_id`, and so
    does the next GET.
- [ ] **Step 2: Run them.** Expected: PASS on today's code.
- [ ] **Step 3: Write the modules and move the routes.** `setGrade` reads the tree first, then sets the grade, then
  calls `closeFor` when every item of the module is graded (an item the tree does not know counts as its own, fully
  graded module, as today). In unclaim the route answers 403 only for a *claimed* request of someone else and leaves
  the 400 to the module, so the order of the two stays. `DELETE /skill-pilots/:sub` calls both `removePilot`s for now.
- [ ] **Step 4: Run the files, `store.test.js`, `skill-logic.test.js` and the guard.** Expected: PASS.
- [ ] **Step 5: Commit** `refactor(web): skill tree, grades and grading requests behind data modules`

### Task 5: Accounts and removing a pilot

**Files:**
- Create: `records/accounts.js`, `records/pilot-removal.js`, `member-facts.js`, `test/accounts-route.test.js`,
  `test/member-facts.test.js` (from `discord-client.test.js`)
- Modify: `auth.js:105-127`, `discord-client.js`, `routes/members.js`, `routes/bookings.js:22-26`, `routes/roster.js`,
  `fp-shared.js`, `server.js:55-81,196`, `store.js`, `test/discord-client.test.js`, `test/helpers-routes.js`,
  `test/fpl1801-sot.test.js`, `PENDING`

**Interfaces (produces):**
- accounts: `all()` (`{ [sub]: { sub, name, callsign, registered_at } }`), `get(sub)`,
  `register({ sub, name, callsign })` (does nothing for a known sub), `rename(sub, { name, callsign })`, `remove(sub)`
- pilot-removal: `removePilot(sub)`, 404 `Pilot not found`
- `member-facts.js`: `resolvedSquadron`, `resolvedRole`, `isCurrentlyOnVacation`, `computeMemberStatus` and
  `validateVacationRange`, moved unchanged; `findRosterEntry(pilot, members)` and `findLinkedPilot(member, accounts)`
  now take the data (an array of members, the accounts map); until Task 6 the callers pass
  `Object.values(store.state.members)`
- `auth.registerPilot(user)` and `auth.requireAuth` become async

- [ ] **Step 1: Pin today's routes.** The first request of an unknown sub registers it (seen in `GET /skill-pilots`),
  a second request keeps `registered_at`; `PUT /skill-pilots/:sub/name` changes the name and cuts it at 64; unknown 404;
  DELETE removes the pilot, their grades and requests and leaves another pilot's; the removed pilot's next request
  registers them again, with no grades.
- [ ] **Step 2: Run them.** Expected: PASS on today's code.
- [ ] **Step 3: Write the modules and move the users.** `pilot-removal` removes grades and requests first and the
  account last: after a failed save the pilot is still listed and the removal can be repeated. `requireAuth` logs a
  failed registration and lets the request pass; the next request tries again. Delete `server.js`'s squadron-override
  migration and `PILOT_SQ_OVERRIDES_FILE`. The tests that set `store.state.pilotRegistry` drop it and use `boot()`.
- [ ] **Step 4: Add the test:** with a broken `saveJSON`, an unknown pilot's `GET /skill-grades` still answers 200.
- [ ] **Step 5: Run the whole suite.** Expected: PASS.
- [ ] **Step 6: Commit** `refactor(web): accounts behind a data module; pure member functions in their own file`

### Task 6: Members, role mapping and the controller check

**Files:**
- Create: `records/members.js`, `records/discord-roles.js`, `test/members-route.test.js`, `test/roster-route.test.js`,
  `test/fp-access.test.js`
- Modify: `routes/members.js`, `routes/roster.js`, `routes/bookings.js`, `discord-client.js`, `fp-shared.js`,
  `routes/flight-plans.js`, `routes/fpl1801.js`, `server.js:47-53`, `store.js`, `PENDING`

**Interfaces (produces):**
- discord-roles: `get()` (`{ [roleName]: { squadron?, role? } }`), `replace(mapping)`
- members: `list()` (array), `get(id)`, `sync(guildMembers)` with `[{ id, nick, username, globalName, roles: [{ id,
  name }] }]`, `setSquadron(id, squadron | null)`, `setRole(id, role | null)`, `linkAccount(id, sub | null)`,
  `addVacation(id, { from, until })`, `changeVacation(id, vacationId, { from, until })`,
  `removeVacation(id, vacationId)`; each change answers with the member as its result (`addVacation` with
  `{ vacation, member }`)
- discord-client: `ensureMembersFresh()`, `refreshMembers()`, new `expireMembers()`; it keeps the cache time itself
- fp-shared: **`isController(req)`** (async), `isAdmin(req)`, `availableSquadrons()` (async). The four old `fp…` names go

- [ ] **Step 1: Pin today's routes.**
  - `/roster`: only active members with a mapping match or an override; an entry with only the old `role` shows it as
    its role; an override wins.
  - `/members`: sorted by callsign, `vacations: []` for an entry without them, `linkedPilot.manual` for a link,
    `nameMismatch` as today. Squadron and role set and cleared; an unknown role label 400; an unknown member 404.
  - Account link: an unknown account 400; one linked to another member 409 `That Casdoor account is already linked to
    GHOST`; an empty `sub` clears it.
  - Vacations: add, change, delete; until before from 400; an unknown entry 404.
  - `/discord-roles`: a mapping with neither squadron nor role 400; `_comment` is dropped; PUT makes the next `/roster`
    ask Discord again (count the calls).
  - Refresh, with `auth.rawRequest` replaced: bots are skipped, the mapping sets squadron and role, someone who left
    disappears from `/roster` but keeps their override, a Discord error is 502.
- [ ] **Step 2: Pin who sees which plans** in `test/fp-access.test.js`, over **both** `/flight-plans` and `/fpl1801`
  (fake SOT), with controller squadron `CTRL`: a member of another squadron gets only their own plans, a 403 on deleting
  someone else's and a 403 on `PATCH /flight-plans/:id/baseops`; a member of `CTRL` and an admin see and may do all.
- [ ] **Step 3: Run them.** Expected: PASS on today's code.
- [ ] **Step 4: Write the modules and move every user.** `sync` works out `callsign`, `autoSquadron`, `autoRole` and
  `matched` from the roles and the mapping, as `refreshMembers` does today, and reads the mapping **before** it reads the
  members. `refreshMembers` throws when `sync` refuses, so the routes still answer 502. In `fpl1801.js`, `seesAll`
  becomes async `maySeeAll`. The predicates get new names on purpose: a caller on the old name fails loudly instead of
  testing a promise.
- [ ] **Step 5: Add the overlap test:** the guild answer is held back, `PUT /members/1/squadron` runs, then the answer
  arrives. The override is still there.
- [ ] **Step 6: Run the whole suite; `grep -rn "fpIs\|seesAll" --include=*.js . | grep -v node_modules` finds nothing
  outside `public/`.** Expected: PASS.
- [ ] **Step 7: Commit** `refactor(web): members and the role mapping behind data modules`

### Task 7: DD175 plans and their settings

**Files:**
- Create: `records/dd175.js`, `records/dd175-config.js`, `test/flight-plans-route.test.js`
- Modify: `routes/flight-plans.js`, `routes/fpl1801.js:53`, `fp-shared.js`, `store.js`, `PENDING`

**Interfaces (produces):**
- dd175: `list()`, `forPilot(sub)`, `get(id)`, `create(plan)` (gives id, `submittedAt`, `status: 'submitted'` and the
  empty `baseOps`), `setBaseOps(id, { approvalSignature, actualDepartureTime, crewListAttached })`, `remove(id)`
- dd175-config: `get()` (`{ controllerSquadron, notifyChannelId }`), `set({ controllerSquadron, notifyChannelId })`

- [ ] **Step 1: Pin today's routes.**
  - Config without a login: `controllerSquadron`, `availableSquadrons` sorted, `isController: false`, no
    `notifyChannelId`; an admin gets it; PUT keeps only the digits of the channel.
  - POST without `callSign` 400; no legs 400; 21 legs 400; a valid one 201 with id and `baseOps.approvedAt: null`.
  - Base ops with a signature sets `approved`, without one leaves `submitted`; unknown plan 404; the owner deletes
    their plan.
  - With a channel set, the Discord post happens after the 201 and a failing one changes nothing.
- [ ] **Step 2: Run them.** Expected: PASS on today's code.
- [ ] **Step 3: Write the modules and move the users.** Cleaning the fields stays in the route.
- [ ] **Step 4: Run the file, `fp-access`, `fpl1801-sot` and the guard.** Expected: PASS.
- [ ] **Step 5: Commit** `refactor(web): DD175 plans and their settings behind data modules`

### Task 8: Controller bookings and positions

**Files:**
- Create: `records/booking-resources.js`, `records/controller-bookings.js`, `records/booking-rules.js`,
  `test/bookings-local.test.js`
- Modify: `routes/bookings-local.js`, `routes/bookings.js`, `booking-notices.js`, `store.js`, `PENDING`,
  `test/helpers-routes.js` (its `boot` becomes a thin wrapper of `test/helpers/boot.js`), `test/bookings-airspace.test.js`
  (its four checks on `h.st` and `h.saves` read `GET /bookings` instead)

**Interfaces (produces):**
- booking-resources: `get()` (`{ ranges, controllers, notifyChannelId }`), `setChannel(id)`, `createController({ id,
  name, frequency })`, `updateController(id, patch)`, `removeController(id)`, `updateRange(id, patch)`, `removeRange(id)`
- controller-bookings: `list()` (controller and range entries only), `get(id)`, `create({ resourceId, startTime,
  endTime, bookedBy })`, `update(id, { startTime, endTime, altitude })`, `remove(id)`, `removeFor(type, resourceId)`
- booking-rules: `removeController(id)`, `removeRange(id)`: the resource and its bookings

- [ ] **Step 1: Pin today's routes.**
  - Positions: create 201, duplicate 409, missing field 400; a member gets 403; deleting one removes its bookings.
  - Bookings: an unknown position is 404 **even with bad times**; end before start 400; an overlap on the same position
    409, on another position 201; back to back 201; only the owner or a booking admin changes or cancels (403).
  - Ranges: POST 410; PUT and DELETE work while one exists and are 410 after the last; a range booking moved to within
    999 ft of another 409 with today's text.
  - An old `airspace` entry in `bookings.json` is not listed, its id answers 404, and it is still in the file after
    another booking is saved (this one check reads the file: no route shows the entry).
- [ ] **Step 2: Run them.** Expected: PASS on today's code.
- [ ] **Step 3: Write the modules and move the users.** `create` and `update` hold the checks in today's order
  (resource, times, altitude, overlap for `create`; times, resource, altitude, overlap for `update`); the owner check
  stays in the route, between finding the booking and `update`. `booking-rules` removes the bookings first.
- [ ] **Step 4: Add the race test:**

```js
const [a, b] = await Promise.all([1, 2].map(() => h.call('POST', '/bookings', tokens.member, slot)));
assert.deepEqual([a.status, b.status].sort(), [201, 409]);
```

- [ ] **Step 5: Run the three booking files and the guard.** Expected: PASS.
- [ ] **Step 6: Commit** `refactor(web): controller bookings and positions behind data modules`

### Task 9: Voice activity and the daily job

**Files:**
- Create: `records/voice-activity.js`, `squadron-day.js`, `voice-calls.js`, `test/voice-activity.test.js`,
  `test/activity-daily-job.test.js`
- Modify: `discord-gateway.js`, `activity-daily-job.js`, `routes/members.js`, `server.js:27-53`, `ACTIVITY_SCORE.md`,
  `PENDING`
- Delete: `scripts/backfill-activity-scores.js`

**Interfaces (produces):**
- voice-activity: `checkpoint({ minutes: [{ member, hourStart, minutes }], callEnds: [{ member, at }] })`,
  `memberDays(id)`, `lastCallEnds()` (`{ [member]: iso }`), `overview(mode, rangeDays)`, `prune()` (370 days)
- voice-calls: `reconcile(voiceStates)`, `update(voiceState)`, `checkpoint()`, `isInCall(id)`
- discord-gateway: `init({ token, guildId })`, `flushAndSave()` (async), nothing else
- activity-daily-job: `init({ checkIntervalMs })`, `rebuildAll()`, `rebuildOne(id)`, `getMemberScore(id)` (sync)

- [ ] **Step 1: Pin today's routes** from a `voice-activity.json` fixture: `/voice-activity/member/:id`, unknown 404;
  `/voice-activity/overview` in all three modes; `lastCallEnd` in `/members`. Expected: PASS on today's code.
- [ ] **Step 2: Write the failing tests** for the new files (`mock.timers` for `Date`):
  - a call from 04:30 to 05:30 UTC credits 30 minutes to the day before and 30 to the new day;
  - mute and unmute change nothing; a change of channel does not end the call; `reconcile` ends a call whose member is
    gone;
  - two `checkpoint()` calls at once credit the time once;
  - after a failed save the minutes are still counted, and the next save writes them;
  - the daily job gives a member with days a score, and excludes days on vacation.
- [ ] **Step 3: Implement.** `voice-calls` works out the hour segments and resets the clocks **before** its first
  `await`; rounding per segment stays as it is. The voice module uses `put(next, { keep: true })`. The file's
  `inCallSince` field is no longer written (nothing reads it). `server.js`'s shutdown awaits `flushAndSave()` before
  `process.exit`. The scores live in memory only: `init` already rebuilds them all at start-up. The day counts as done
  only after a rebuild that succeeded, so a failed one is tried again after 15 minutes.
- [ ] **Step 4: Run the whole suite.** Expected: PASS.
- [ ] **Step 5: Commit** `refactor(web): voice activity behind a data module; activity scores in memory only`

### Task 10: `store.state` goes; check against real data; documents

**Files:**
- Modify: `store.js`, `test/store.test.js`, `test/no-store-state.test.js`, `CLAUDE.md` (sourcedcs-web),
  `docs/wip/DES-SSOT-P06.md` (status, and the points of "Calls I made"), `docs/wip/SSOT-HANDOFF.md`

- [ ] **Step 1: Delete `state`, every `*_FILE` and the `loadJSON`/`saveJSON` exports from `store.js`**, and `PENDING`
  from the guard. `auth.js` reads `config.json` with `json-file.js` directly. `test/store.test.js`'s two `saveJSON`
  tests go: `json-file.test.js` has them.
- [ ] **Step 2: Run the whole suite.** Expected: PASS, the guard with no exception.
- [ ] **Step 3: Compare old and new on the same data.** Start `main`'s website and this one, each on its own copy of
  one data directory, without Discord settings, and compare every GET route as an admin and as a member. Print only the
  paths that differ, never the bodies. Expected differences: `/health`'s time, scores' `updatedAt`, `/hero-image`
  (gone). First on the tests' fixtures; before the deploy on a copy of prod's `data/*.json`, which **the maintainer**
  fetches to a folder outside the repo and deletes afterwards.
- [ ] **Step 4: Start the server for real** on the copy, open the roster, skills, events, bookings and flight plan
  pages, then stop it with SIGTERM. Expected: no error in the log, exit code 0.
- [ ] **Step 5: Update the documents.** `CLAUDE.md`: `records/`, the guard, `DATA_DIR`, the test harness.
- [ ] **Step 6: Commit** `refactor(web): store.state is gone`
- [ ] **Step 7: One review of the whole branch**, then merge to local `main` when the maintainer says so.

---

## For the CRC rework (`sm-s3`), when it merges `main`

Its new `PUT /fpl1801/:id` calls `seesAll(req)`. That name is gone here, so the route throws at once instead of letting
everyone amend every plan. Change it to `await maySeeAll(req)`, wrap the handler in `route()`, and move
`test/fpl1801-amend.test.js` from `store.state` to `boot()`. Nothing else of the rework is in these files.

## Calls I made, for you to check

1. **The hero image goes now**, not in step 6: otherwise it needs a module that exists only to be deleted.
2. **The old squadron-override migration goes now**, not in step 1. It runs only while `members.json` is empty.
3. **Activity scores are no longer written to disk**, and the backfill script goes. They are rebuilt at every start.
4. **A failed save changes nothing.** Today the page shows the unsaved change until the next restart.
5. **A failed registration no longer blocks the request** (today: 500 on that pilot's first request).
6. **Pages get no "old data" mark yet.** The routes already send `X-SOT-As-Of`; the marks come with step 1, when an
   old answer first exists.
7. **Claiming a request someone else has claimed still overwrites it.** The design fixes that in step 2.
8. **A squadron id is compared after cleaning** (found by the midway review). Today `" 101 "` is stored as a second
   `101`; now it is refused.
9. **A base-ops signature of blanks only no longer approves a DD175 plan.** Today it approves with an empty signature.

Rolling back is safe: every file keeps its format, so the old website reads what the new one wrote.
