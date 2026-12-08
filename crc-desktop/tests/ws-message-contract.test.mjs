// The WebSocket message-type contract between crc-sync and crc-desktop (app.js's onmessage switch, the EFSP message
// registry, the send helpers). Nothing compiles the two sides against each other: a type the server starts sending that
// the client has no handler for is dropped silently, and a type a client send helper emits that no server dispatcher
// knows is a dead button (docs/wip/PARITY.md, concern S-12 / D-9).
//
// The server side is crc-sync's own wire surface (tools/wire-surface.js computeSurface, what tests/wire-protocol.test.mjs
// records, docs/adr/0103), computed live from its code. Since state model stage 2 (Task 17) the client holds no Strip
// UI: the flight wire (`flight-*`) is stage 3's client, listed below so a NEW flight type still has to be acknowledged.

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import { readClient, matchAll, CLIENT_JS, REPO } from './helpers/mirror-source.mjs';
import { permissive } from './helpers/client-env.mjs';
import { freshGraph } from './helpers/fresh-graph.mjs';

const require = createRequire(import.meta.url);
const { computeSurface } = require(path.join(REPO, 'crc-sync/tools/wire-surface.js'));
const { serverToClient: SENT_BY_SERVER, clientToServer: ACCEPTED_BY_SERVER } = computeSurface();

// The flight wire (crc-sync src/flight-runtime/wire/): stage 3 builds the client that speaks it.
const STAGE_3_FRAMES = ['flight-ack', 'flight-delta', 'flight-snapshot'];
const STAGE_3_MESSAGES = ['flight-answer', 'flight-bind', 'flight-create', 'flight-end', 'flight-entry', 'flight-resync', 'flight-undo', 'flight-view'];

// ── server -> client ────────────────────────────────────────────────────────
// app.js's ws.onmessage switch, and every `efsp-*` / `radio-*` frame routed through dispatchEfspMessage(), whose
// modules register their types at load (CMSG, panels/efsp/efsp-message-registry.js). Read live: every module under
// panels/ is loaded into one fresh graph so each registration runs.
const APP = readClient('app.js');
const SWITCH_FROM = APP.indexOf('switch (msg.type)');
const CORE_CASES = (() => {
  assert.ok(SWITCH_FROM > 0, 'app.js no longer has `switch (msg.type)`');
  const rest = APP.slice(SWITCH_FROM);
  const end = rest.search(/\n    \}\n/); // the switch ends at the first line that closes it at its own indent
  return matchAll(rest.slice(0, end > 0 ? end : rest.length), /case '([a-z][a-z-]*)':/g);
})();
const REGISTERED = await (async () => {
  globalThis.setInterval = () => 0;
  document.getElementById = () => permissive();
  process.on('unhandledRejection', () => {});
  const g = freshGraph();
  const walk = (dir) => fs.readdirSync(dir, { withFileTypes: true })
    .flatMap(e => e.isDirectory() ? walk(path.join(dir, e.name)) : (e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));
  await g.import('app.js');
  for (const f of walk(path.join(CLIENT_JS, 'panels'))) await g.import(f);
  await g.import('radio/relay-feed.js'); // the relay's frames (docs/adr/0160); radio/ also holds a worklet, so not walked
  return (await g.import('panels/efsp/efsp-message-registry.js')).registeredEfspTypes();
})();
const HANDLED_BY_CLIENT = [...new Set([...CORE_CASES, ...REGISTERED])].sort();

// Server types the client deliberately does not switch on, each with its reason.
const SERVER_ONLY_OK = {
  // connect()'s onmessage handles it before the switch, because it ends the connection (crc-sync docs/adr/0103).
  'update-required': 'handled in app.js connect() ahead of the switch',
  ...Object.fromEntries(STAGE_3_FRAMES.map(t => [t, 'the flight wire: stage 3 builds its client'])),
};

test('the scans find the wire at all (guards against a scan that silently finds nothing)', () => {
  assert.ok(SENT_BY_SERVER.length >= 15, `only found ${SENT_BY_SERVER.join(', ')}`);
  assert.ok(HANDLED_BY_CLIENT.length >= 15, `only found ${HANDLED_BY_CLIENT.join(', ')}`);
  for (const t of ['snapshot', 'delta', 'init', 'efsp-snapshot', 'efsp-positions-ack']) {
    assert.ok(SENT_BY_SERVER.includes(t), `server scan missed ${t}`);
    assert.ok(HANDLED_BY_CLIENT.includes(t), `client scan missed ${t}`);
  }
  for (const t of [...STAGE_3_FRAMES]) assert.ok(SENT_BY_SERVER.includes(t), `the server no longer sends ${t}: drop it from STAGE_3_FRAMES`);
});

test('every message type the server sends is handled by the client', () => {
  const unhandled = SENT_BY_SERVER.filter(t => !HANDLED_BY_CLIENT.includes(t) && !(t in SERVER_ONLY_OK));
  assert.deepEqual(unhandled, [], `server sends type(s) the client has no handler for: ${unhandled.join(', ')}`);
});

test('every type the client handles is one the server actually sends', () => {
  const dead = HANDLED_BY_CLIENT.filter(t => !SENT_BY_SERVER.includes(t));
  assert.deepEqual(dead, [], `the client handles type(s) no server file sends: ${dead.join(', ')}`);
});

// ── client -> server ────────────────────────────────────────────────────────
const CLIENT_SEND_FILES = ['panels/efsp/efsp-ws.js', 'panels/aprt-panel.js', 'panels/aprt-atis-freqs.js', 'geo.js', 'iff.js'];
const SENT_BY_CLIENT = [...new Set([
  ...matchAll(CLIENT_SEND_FILES.map(readClient).join('\n'), /type:\s*'([A-Za-z-]+)'/g),
  ...matchAll(readClient('radio/relay-feed.js'), /LINK_GROUPS_TYPE = '([a-z-]+)'/g),
])].sort();

test('the send scan finds the client\'s sends', () => {
  assert.ok(SENT_BY_CLIENT.length >= 10, `only found ${SENT_BY_CLIENT.join(', ')}`);
  assert.ok(ACCEPTED_BY_SERVER.length >= 10, `only found ${ACCEPTED_BY_SERVER.join(', ')}`);
});

test('every message type a client send helper emits is accepted by the server', () => {
  const dead = SENT_BY_CLIENT.filter(t => !ACCEPTED_BY_SERVER.includes(t));
  assert.deepEqual(dead, [], `client sends type(s) the server does not accept: ${dead.join(', ')}`);
});

test('every type the server accepts is sent by the client, or is the flight wire stage 3 sends', () => {
  const orphan = ACCEPTED_BY_SERVER.filter(t => !SENT_BY_CLIENT.includes(t));
  assert.deepEqual(orphan, STAGE_3_MESSAGES, 'a type the server accepts and no client file sends (stage 3\'s are listed in STAGE_3_MESSAGES)');
});

// S-12 (ruling in decisions.md): the resync path is reachable from the shipped UI. Its answer is an
// `efsp-resync-reply` carrying the store slices (`answer: 'stores'`), which the client handles.
test('S-12: efsp-resync is wired: one registry observer in efsp-ws.js asks on a frame gap and a heartbeat gap', () => {
  assert.equal(SENT_BY_SERVER.includes('efsp-resync-ack'), false);
  assert.ok(HANDLED_BY_CLIENT.includes('efsp-resync-reply'), 'the client has no handler for efsp-resync-reply');
  const WS = readClient('panels/efsp/efsp-ws.js');
  assert.match(WS, /addEfspMessageObserver\(noteEfspFrameForSync\)/);
  const from = WS.indexOf('function noteEfspFrameForSync(');
  assert.ok(from > 0, 'noteEfspFrameForSync missing from efsp-ws.js');
  const body = WS.slice(from, WS.indexOf('\n}\n', from));
  assert.match(body, /efspFrameGapsOf\(msg\)[\s\S]*requestEfspResync\(/, 'a frame gap does not request a resync');
  assert.match(body, /heartbeatGaps\(msg\)[\s\S]*requestEfspResync\(/, 'a heartbeat gap does not request a resync');
  const req = WS.indexOf('function requestEfspResync(');
  assert.match(WS.slice(req, WS.indexOf('\n}\n', req)), /_sendEfsp\(\{ version: 1, type: 'efsp-resync'/);
});

// CMSG: the registry itself. A type registered twice would let a later module silently replace an earlier handler.
test('the EFSP message registry throws on a duplicate type, ignores an unknown one, and routes by type', async () => {
  const { registerEfspMessage, dispatchEfspMessage, registeredEfspTypes } = await freshGraph().import('panels/efsp/efsp-message-registry.js');
  const seen = [];
  registerEfspMessage('efsp-x', (m) => seen.push(m.n));
  assert.throws(() => registerEfspMessage('efsp-x', () => {}), /already registered/);
  assert.equal(dispatchEfspMessage({ type: 'efsp-nope' }), false);
  assert.equal(dispatchEfspMessage({ type: 'efsp-x', n: 1 }), true);
  assert.deepEqual(seen, [1]);
  assert.deepEqual(registeredEfspTypes(), ['efsp-x']);
  assert.ok(REGISTERED.includes('efsp-snapshot') && REGISTERED.length >= 10, `registered: ${REGISTERED.join(', ')}`);
});
