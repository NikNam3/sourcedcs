// One controller's CRC: a socket to the real hub, and crc-desktop's own flight store (app/public/js/panels/flight/
// flight-store.js) fed by what the hub sends. It asks for a resync as crc-desktop's flight-ws.js does.
import { EventEmitter } from 'node:events';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const { WIRE_PROTOCOL } = createRequire(import.meta.url)('../../src/wire-protocol.js');
const STORE = pathToFileURL(path.join(import.meta.dirname, '../../../crc-desktop/app/public/js/panels/flight/flight-store.js')).href;
const OPEN = 1;
const CLOSED = 3;
const RETRY_BEATS = 10;

let copies = 0;
/** A flight store of its own: the module keeps one state per instance. */
export const newStore = () => import(`${STORE}?copy=${++copies}`);

/**
 * @param {{ world: object, name: string, hats: { [facilityId: string]: string[] }, store: object }} d `store` from newStore()
 */
export function createClient({ world, name, hats, store }) {
  let ws = null;
  let sent = 0;
  let waiting = null; // { id, ack }: the message being answered; the hub answers before `send` returns
  let behind = 0;
  let waited = null;
  const c = { name, hats: Object.values(hats).flat(), store, resyncs: 0, refusals: new Map(), loseNext: false, deaf: false, unsure: 0, contacts: 0 };

  function resync() {
    if (waited !== null || c.deaf) return;
    waited = 0;
    c.resyncs += 1;
    say({ type: 'flight-resync', version: 1 });
  }

  function onBeat({ flightSeq, flightEpoch }) {
    const at = store.flightPosition();
    if (!at) return;
    if (waited !== null && ++waited >= RETRY_BEATS) waited = null;
    if (flightEpoch !== at.epoch) { resync(); return; }
    behind = flightSeq > at.seq ? behind + 1 : 0;
    if (behind >= 2) resync();
  }

  function onDelta(msg) {
    if (c.loseNext) { c.loseNext = false; c.unsure = Date.now(); return; }
    const at = store.flightPosition();
    if (!store.applyFlightDelta(msg) && at && msg.flightSeq > at.seq + 1) resync();
  }

  function hear(raw) {
    const msg = JSON.parse(raw);
    if (msg.type === 'flight-snapshot') { store.applyFlightSnapshot(msg); waited = null; behind = 0; }
    else if (msg.type === 'flight-delta') onDelta(msg);
    else if (msg.type === 'efsp-heartbeat') onBeat(msg);
    else if (msg.type === 'delta') c.contacts += msg.updated?.length ?? 0;
    else if (msg.type === 'update-required') throw new Error('the soak speaks another wire protocol');
    if (waiting && msg.clientMutationId === waiting.id) waiting.ack = msg;
  }

  function say(msg) { ws.emit('message', JSON.stringify(msg)); }

  c.connected = () => ws !== null;

  c.connect = () => {
    ws = Object.assign(new EventEmitter(), { readyState: OPEN, send: hear, close() {} });
    const { _wss: server } = world.app.wsHub;
    server.clients.add(ws);
    server.emit('connection', ws, { url: `/feed?protocol=${WIRE_PROTOCOL}&client=soak`, crcUser: { name }, headers: {} });
    c.signOn();
  };
  c.signOn = () => { for (const [facilityId, signedOn] of Object.entries(hats)) say({ type: 'efsp-set-positions', version: 1, facilityId, signedOn }); };
  c.signOff = () => { for (const facilityId of Object.keys(hats)) say({ type: 'efsp-set-positions', version: 1, facilityId, signedOn: [] }); };
  c.disconnect = () => {
    const gone = ws;
    ws = null;
    world.app.wsHub._wss.clients.delete(gone);
    gone.readyState = CLOSED;
    gone.emit('close');
    waited = null;
  };

  /** One flight message and its answer. */
  c.ask = (type, body) => {
    waiting = { id: `${name}-${++sent}`, ack: null };
    say({ type, version: 1, clientMutationId: waiting.id, ...body });
    const { ack } = waiting;
    waiting = null;
    if (!ack) throw new Error(`${type} was not answered`);
    if (ack.ok === false) c.refusals.set(ack.refusal.code, (c.refusals.get(ack.refusal.code) ?? 0) + 1);
    return ack;
  };

  /** Every version the controller reads on the strip or place. */
  c.basedOn = (id) => {
    const on = store.flightRecord(id) ?? store.flightPlaces().find(p => p.id === id);
    const versions = (pairs) => Object.fromEntries(pairs.map(([k, x]) => [k, x.version]));
    return { facts: versions(Object.entries(on.facts)), relations: versions(store.relationsOf(id).map(r => [r.id, r])) };
  };
  c.type = (hat, subjectId, text) => c.ask('flight-entry', { hat, subjectId, text, basedOn: c.basedOn(subjectId) });
  return c;
}
