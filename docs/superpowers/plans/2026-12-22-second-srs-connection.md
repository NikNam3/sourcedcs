# More Than 11 Radios: Further SRS Connections in CRC

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or
> superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A controller hears and transmits on every frequency of all their Positions. CRC opens one SRS connection per 11 distinct
channels. Everyone hears a transmission once, and the controller hears no echo.

**Architecture:** The local server's SRS session keeps the radios, the push-to-talk and the state, once. Below it a pool holds the
SRS connections; above it nothing knows how many there are. crc-sync's relay already has such a pool: both now use the same files.

**Tech Stack:** crc-desktop `app/srs/` (CommonJS, `net`, `dgram`), the renderer's ES modules, crc-sync's byte-equal copy, `node:test`.

**Spec:** `docs/superpowers/specs/2026-12-22-center-overflights-design.md`, §8 "A second SRS connection in CRC", §9, §10 step 3.

## Today, and what the SRS server does

- `radio-set.js` gives slots to 11 distinct channels: guards, intercom, Positions, manual radios. The rest gets `no SRS slot (11 in
  use)`: not tuned, not linked, never keyed. `radio-slots.js` checks the 11 again.
- crc-sync refuses a link group of more than 11 channels (`relay-wire.js`), and with it the session's whole list. All Positions
  are one group, so lifting only the client's limit would stop the relay for that controller.
- A new Position changes the SRS name, and a new name drops and remakes the SRS connection.

Read in the SRS server's source (commit `d01f540`: `UDPVoiceRouter.cs`, `ServerSync.cs`, `PlayerRadioInfoBase.cs`):

- It sends a packet once to each other client that is tuned to any of its frequencies. **It does not check that the sender is tuned
  to them.** So one connection can transmit on all frequencies.
- It never sends a packet back to its sender. Our other connections are other clients to it, so they do get it.
- Intercom goes by the unit id in the packet, not by the connection that sends it.
- It has no limit per address. A client is its GUID.
- It learns a voice address only from a GUID it already knows. A voice ping that overtakes the first SYNC is answered but not
  stored, and that client is deaf until the next ping, 15 s later.
- A RADIO_UPDATE changes the client's name too.

## Decisions

| Question | Decision |
| --- | --- |
| How many connections | As many as needed, `ceil(channels / 11)`, at most 8: 88 channels, the relay's limit. Two is not a special case |
| Which channel where | A channel stays where it is. New ones fill the first connection with room |
| Below 11 again | The last connection's channels move to the others, which are tuned first; then it closes |
| Transmitting | **One packet with all frequencies, from one connection**: the first that is ready, for the whole transmission |
| Echo | A packet whose `originalGuid` is any of ours is dropped, also when it comes from the relay |
| One packet on two connections | Matched against all radios, then the first copy plays (`originalGuid` and packet number, as today) |
| GUID | The first connection keeps one per app run. Every further one gets a new one each time it opens |
| Name | The first as today, the others with ` 2`, ` 3` behind it |
| Intercom | Takes one channel, first in its connection. Only that connection reports the unit id, the others 0, so other controllers' intercom list shows us once |
| Transponder, position, coalition | The same on every connection as today: transponder off, no position, coalition 0 |
| Volume, mute, ear | By radio in the renderer. Not touched |
| One connection drops | It reconnects by itself. The others go on receiving, and transmissions still go out on every frequency |
| Linking | crc-sync takes groups of up to 88 channels. How it relays does not change |

**What the controller sees:** the note `no SRS slot` is gone. With one connection down, the panel's existing amber line says
`not receiving APP, TWR: <reason>`, also for the moment a further connection takes to open.
No new element, so no mockup.

## Does this duplicate any existing or new system?

Searched 2026-12-22 in `crc-desktop/app/srs`, `app/public/js/radio`, `crc-sync/src/radio` and `crc-sync/src/srs-client.js`.

| Piece | Verdict |
| --- | --- |
| Spreading channels over connections | Exists: `relay-pool.js`. **Moved** to `connection-pool.js`, used by both. `relay-pool.js` is deleted |
| One SRS client, TCP and UDP together | Exists twice: in `srs-session.js` and `relay-srs-client.js`. **One** `srs-connection.js` replaces both |
| First copy of a packet | Exists twice: `rx-dedupe.js` and inside `relay-pool.js`. **One** `rx-dedupe.js`; the relay names its own key |
| Sharing between the two services | The hand copy in `crc-sync/src/radio/srs/` under its byte-equal test, three files more. No package, no second way |
| Number of slots | Counted three times today (`link-groups.js`, `radio-slots.js`, `relay-wire.js`). **Once**: `MAX_RADIOS`, with `MAX_CONNECTIONS` in the pool |
| Who is on the SRS server | Moved out of `srs-session.js` into its own file. crc-sync's `srs-client.js` stays: it reads transponders |
| Test server | `e2e/tools/try-out/fake-srs.js` only says squawks and has no voice. The new test helper routes voice in memory and stays apart |

## Wiring

| Part | Holds | Knows |
| --- | --- | --- |
| Renderer (`radio-engine.js`) | radios, sound | one `/srs` socket |
| `srs-session.js` | slots, push-to-talk, packet number, unit id | the pool |
| `connection-pool.js` | which channel is on which connection | connections |
| `srs-connection.js` | one GUID, one TCP and one UDP link | nothing above it |

- Radios go down, packets and state come up. No connection knows another one.
- The session builds its state from the connections each time it is asked. Nothing keeps a second copy.
- The `/srs` messages stay; `name` is new.

## Global Constraints

- "No duplicated structure", "state in one place", "no long call chains" (human).
- The copies stay byte for byte equal (`crc-sync/tests/radio-srs-copies-parity.test.mjs`).
- The feed's wire does not change: no new message, frame or key, so no `wire:record` and no protocol bump. But a new CRC needs the
  new crc-sync for groups over 11, and the protocol gate does not see this: **crc-sync is deployed first**, then the client is tagged.
- Packaging: the new files are under `app/`, which `build.files` already takes. `package.json` is not touched.
- Files stay under about 300 lines, one job each. Tests with `nice -n 19`, only the named files; both full suites once, in Task 5.
- No test contacts an SRS server. Nothing is pushed, tagged or deployed without the human's approval.
- Commit by path. Messages end with `Co-Authored-By: Claude Opus 5.6 <noreply@anthropic.com>`.

## Review Focus

1. A pilot tuned to two of our frequencies that sit on two connections hears us once (Task 5).
2. We never hear ourselves: directly, through the relay, or after the sending connection changed (Tasks 2, 5).
3. A new connection hears at once, not after 15 s (Task 1).
4. The relay is in use today and changes its insides: same packets as before for a network of up to 11 (Task 1).
5. The second connection drops while the key is down, or the first one does: the call goes on, and the amber line is right (Task 2).

---

### Task 1: One pool and one connection, used by the relay

**Files:**
- Create in `crc-desktop/app/srs/`, copied to `crc-sync/src/radio/srs/`: `srs-connection.js`, `connection-pool.js`
- Modify, both copies: `srs-guid.js`, `sync-link.js` (`getName` instead of `name`), `voice-link.js` (`ping()`); copy `rx-dedupe.js` over
- Modify: `crc-sync/src/radio/relay-srs-client.js` (only what makes it the relay: name, coalition, radios), `relay-service.js`,
  `relay-wire.js`; `crc-desktop/app/srs/srs-session.js` (only the `getName` call). Delete: `crc-sync/src/radio/relay-pool.js`
- Test: `crc-desktop/tests/srs-connection.test.js`, `crc-desktop/tests/srs-connection-pool.test.js`, `crc-desktop/tests/srs-sync-link.test.js`,
  `crc-sync/tests/radio-relay-{decision,service}.test.mjs`, `crc-sync/tests/radio-srs-copies-parity.test.mjs` (eight files)

**Interfaces:**
- `createOwnGuids(make = makeSrsGuid): { app: string, fresh(): string, has(guid): boolean }`; `has` knows every GUID it ever gave out
- `createRxDedupe({ keepMs?, keyOf?(packet): string })`; default key as today, the relay's is `guid` and packet number
- `createSrsConnection({ host, port, guid, getName(), coalition, radioInfo(channels), onPacket(packet, conn), onState(), onMessage?(msg), deps?, log? }):
  { guid, setChannels(channels), channels(), refresh(), send(packet): boolean, stop(), state(): { connected, udpReady, versionMismatch, error, droppedPackets } }`.
  The first `setChannels` starts it. `refresh()` sends the radios again if they, the name or the selection changed
- `splitChannels(prev, channels, { perConnection?, maxConnections? }): { split: string[][], untuned: string[] }`: never more
  connections than needed, no empty ones, order kept
- `createConnectionPool({ createConnection(index) }): { setChannels(channels), connections(): conn[], untuned(): string[], stop() }`;
  `MAX_CONNECTIONS = 8`

- [ ] **Step 1: Failing tests.** Run them with `nice -n 19 node --test`: FAIL.

```js
// connection
test('it starts with its first channels and refuses a twelfth');
test('after the server\'s SYNC answer it pings again, so the server knows its voice address at once');
test('a TCP reconnect keeps the GUID and opens a new voice socket');
// pool
test('11 channels one connection, 12 two, 25 three; 90: 88 tuned, 2 untuned');
test('a 12th channel leaves the first connection untouched: no message sent on it');
test('from 12 to 11: the channel is tuned on the first connection before the second one stops');
test('no channels: no connection');
// relay
test('a network of 14 channels: one relayed packet per pilot packet, with 13 frequencies');
test('a group of 14 channels is taken; one of 89 is refused');
```

- [ ] **Step 2: Implement.** The relay's own dedupe and its status text move from the pool into `relay-service.js`. `relay-wire.js` takes its
  channel limit from the pool's two constants. Two old tests change on purpose: the split's "closed when empty" case (14 channels
  left are now two connections, none empty) and the group limit.
- [ ] **Step 3:** Run them again, plus `srs-session.test.js` and `srs-voice-link.test.js`. Expected: PASS.
- [ ] **Step 4:** Commit: `refactor(radio): one SRS connection and one pool for CRC and the relay`.

### Task 2: The session works on the pool

**Files:**
- Create: `crc-desktop/app/srs/srs-client-list.js`
- Modify: `crc-desktop/app/srs/{srs-session,radio-slots,srs-route}.js`
- Test: `crc-desktop/tests/srs-session.test.js`, `srs-radio-slots.test.js`, `srs-route.test.js`, new `srs-client-list.test.js`

**Interfaces:**
- `buildSlots(radios): { slots: { key, radioIds, hz, modulation, name }[], invalid: string[] }`: all channels, no limit; `key` is what the pool
  spreads. `matchRadioIds`, `txChannels` and `selectedSlot` keep their signatures
- `slotsOf(slots, keys): slot[]`: one connection's slots, the intercom first
- `createClientList({ isOwn(guid) }): { heard(msg): boolean, clear(): boolean, list(): { name, unitId }[] }`; true when the list changed
- `createSrsSession` takes `guids` (`createOwnGuids`) instead of `guid`; `attachSrsRoute` returns `{ guids, close }`
- State: `overflowRadioIds` goes (nothing reads it). `connected` and `udpReady` are true when one connection is. `error`, first that applies:
  channels past 88, the push-to-talk's error, `not receiving <radios>: <reason>` when some but not all connections are ready, the
  connection's own error

- [ ] **Step 1: Failing tests.** Run them with `nice -n 19 node --test`: FAIL.

```js
test('14 radios: two connections with 11 and 3 radios, named "X" and "X 2", two GUIDs');
test('a group on both transmits one packet with every frequency, on the first connection only');
test('our packet arriving on the other connection is dropped; so is the relay\'s copy of it');
test('a pilot\'s packet on two connections plays once and lights every radio it matches');
test('the unit id is on the connection with the intercom only; intercom packets still carry it');
test('second connection down: connected, error names its radios, a group still goes out on every frequency');
test('first connection drops with the key down: the next frame goes out on the second, the numbers go on');
test('it comes back with the key still down: the call stays where it is');
test('all down: not connected, transmission refused as today');
test('client list: both connections fill one list, none of ours in it, empty when all are down');
test('client list: a message without radios keeps the unit id');       // the server sends those when a pilot moves
```

- [ ] **Step 2: Implement.** One packet counter for the session, not one per connection. A packet's `guid` and `originalGuid` are the sending
  connection's.
- [ ] **Step 3:** Run them again. Expected: PASS. Old tests change only in `guid`/`guids` and the limit of eleven.
- [ ] **Step 4:** Commit: `feat(crc-desktop): one SRS connection per eleven radios`.

### Task 3: A new name without a new connection

Staffing a Position is when a further connection opens. Today it also drops the first one, for the name's sake.

**Files:**
- Modify: `crc-desktop/app/srs/srs-session.js`, `srs-route.js`, `crc-desktop/app/public/js/radio/radio-engine.js`, `srs-socket.js` (`reconnect` goes if
  nothing else calls it)
- Test: `crc-desktop/tests/srs-session.test.js`, `srs-route.test.js`, `radio-core-audio.test.mjs`

**Interfaces:**
- `/srs` message `{ type: 'name', name }`; `session.setName(name: string)`, which refreshes every connection
- `setIdentity({ name })` keeps its signature

- [ ] **Step 1: Failing tests.** Run them with `nice -n 19 node --test`: FAIL.

```js
test('setName sends one RADIO_UPDATE with the new name on each connection and opens no socket');
test('the route cleans the name as in hello');
test('setIdentity on an open socket sends the name and does not reconnect; a later reconnect says hello with it');
```

- [ ] **Step 2: Implement.**
- [ ] **Step 3:** Run them with `radio-only.test.mjs`. Expected: PASS.
- [ ] **Step 4:** Commit: `fix(crc-desktop): staffing a Position no longer drops the radio`.

### Task 4: The panel's limit goes

**Files:**
- Modify: `crc-desktop/app/public/js/radio/{link-groups,radio-set,radio-row,radio-engine,radio-engine-state}.js` (`SRS_SLOTS`,
  `NO_SLOT_CONFLICT`, `assignSlots`, `slotKeyOf` and `overflowRadioIds` go)
- Test: `crc-desktop/tests/radio-set.test.mjs`, `radio-intercom.test.mjs`, `radio-relay.test.mjs`

**Interfaces:** `buildRadioSet` keeps its signature and shape; `conflict` is now only a linking conflict.

- [ ] **Step 1: Failing tests.** Run them with `nice -n 19 node --test`: FAIL.

```js
test('six Positions with UHF and VHF: 14 radios, none in conflict, all twelve Position radios linked and keyed together');
test('the link groups sent to crc-sync have all twelve channels');
```

- [ ] **Step 2: Implement.** The old slot tests go with the code they test.
- [ ] **Step 3:** Run every `radio-*` test and `module-graph.test.mjs`. Expected: PASS.
- [ ] **Step 4:** Commit: `feat(crc-desktop): no limit of eleven radios in the panel`.

### Task 5: Everything together, and the papers

**Files:**
- Create: `crc-desktop/tests/helpers/srs-router.js` (in memory, gives `net` and `dgram`; routes by the rules listed at the top),
  `crc-desktop/tests/srs-many-radios.test.js`,
  `docs/adr/0195-one-srs-connection-per-eleven-radios.md` (check that the number is free on every branch; it amends 0158 §2 and
  0160 §2 and §4)
- Modify: `crc-desktop/README.md` (the SRS radio), `CLAUDE.md` (the radio and relay lines), `infra/RUNBOOK.md` (several `CRC …` entries of one
  controller in the SRS list; crc-sync before the client), the header comments that say eleven

- [ ] **Step 1: Failing tests**, with real sessions and crc-sync's real relay service on the router:

```js
test('a pilot tuned to a frequency of each connection hears the controller once, and the controller hears nothing');
test('the same with the relay on and a second controller whose group overlaps');
test('a pilot heard directly and through the relay, on two connections, plays once');
test('two controllers with 14 radios each talk on the shared intercom, once');
test('the voice ping overtakes the SYNC: the new connection still hears the next packet');
test('from 14 radios to 9 and back while a pilot talks: every packet once, but for those in flight at a move');
```

- [ ] **Step 2:** Run it. Expected: PASS if Tasks 1 to 4 are right. Break the own-GUID check by hand once: the first test must fail.
- [ ] **Step 3:** Write the papers.
- [ ] **Step 4:** Run both full unit suites, crc-sync and crc-desktop. Expected: all pass.
- [ ] **Step 5:** One review of the branch against the spec and the Review Focus. Fix, and run the affected files again.
- [ ] **Step 6:** Commit: `docs: one SRS connection per eleven radios`. Then stop.

**With the human, on a real SRS server, before a release:** 14 radios and a stock SRS client tuned to one frequency of each connection.
It hears us once on both, also on a frequency the sending connection is not tuned to; it reads our name; the intercom works both
ways; going from 14 radios to 9 while it talks loses no word; linked frequencies are relayed as before; staffing a Position during a call
does not cut it.
