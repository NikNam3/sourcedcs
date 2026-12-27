// The flight wire's test kit (STATE-MODEL-PLAN-S2 Task 12): a real flight store over the store kit (temp state dir, the
// Incirlik and Center fixture directory), the fixture Lookups (every flight filed from LTAG, so CAF clears; `over`
// replaces members, `roles` the Position -> role map; `directory` another facility directory), a fake staffing whose hats the test sets per controller, a fake
// plan link, the store kit's real CodeAllocator, a fake world feed (`feed.bindByHand` records each call, answers
// `feed.answer` when the test sets one, else binds through the store and answers true), and the wire.
// `session(controllerId, hats)` makes a hub-like session and gives it its snapshot; `send(session, type, body)` is one
// round trip; `deliver(frames)` is the hub's delivery path (every session's filterForSession, nulls dropped) and answers
// session -> frames.
import { createRequire } from 'node:module';
import { storeKit } from './flight-store-kit.mjs';
import { fixtureLookups } from './flight-lookups.mjs';

const require = createRequire(import.meta.url);
const { createFlightWire } = require('../../src/flight-runtime/wire/index.js');

export function wireKit({ over = {}, filed = {}, notes = {}, directory, pilotVoices } = {}) {
  const kit = storeKit({ directory });
  const lookupsFor = () => fixtureLookups({ filedPlan: () => ({ departure: 'LTAG', destination: null }),
    staffed: (p) => kit.staffed.has(p), ...over });
  const store = kit.make({ lookupsFor });
  const hatsTable = new Map();
  const staffing = { hatsOf: (cid) => [...(hatsTable.get(cid) ?? [])].sort() };
  const adopted = [];
  const planLink = {
    filedOf: (id) => filed[id] ?? null,
    planNoteOf: (id) => notes[id] ?? null,
    adopt: ({ hat, create }) => { adopted.push({ hat, create }); return create; },
  };
  const feed = {
    calls: [], answer: null,
    bindByHand(flightId, trackId) {
      feed.calls.push([flightId, trackId]);
      if (feed.answer) return feed.answer;
      store.bind(flightId, { track: trackId });
      return true;
    },
  };
  let n = 0;
  const outside = [];
  const wire = createFlightWire({ store, staffing, directory: kit.directory, planLink, codes: kit.codeAllocator, lookupsFor,
    clock: { now: () => kit.t.now }, wallClock: { now: () => kit.t.wall }, feed, ...(pilotVoices ? { pilotVoices } : {}) });
  wire.onFrames((f) => outside.push(f));
  const sessions = [];

  const w = {
    kit, store, wire, staffing, planLink, adopted, feed, sessions, outside, filed, notes,
    setHats(controllerId, hats) { hatsTable.set(controllerId, hats); },
    session(controllerId, hats) {
      hatsTable.set(controllerId, hats);
      const s = { controllerId };
      sessions.push(s);
      s.snapshot = wire.snapshotFor(s);
      return s;
    },
    send(session, type, body = {}) {
      return wire.handle(session, { type, version: 1, clientMutationId: `m${++n}`, ...body });
    },
    deliver(frames) {
      const out = new Map(sessions.map(s => [s, []]));
      for (const f of frames) {
        for (const s of sessions) {
          const got = wire.filterForSession(s, f);
          if (got) out.get(s).push(JSON.parse(JSON.stringify(got)));
        }
      }
      return out;
    },
    /** send, which must be acked ok; delivers its frames. */
    ok(session, type, body) {
      const r = w.send(session, type, body);
      if (!r.ack.ok) throw new Error(`${type} ${JSON.stringify(body)}: ${JSON.stringify(r.ack.refusal)}`);
      return { ...r, out: w.deliver(r.frames) };
    },
    /** A typed line on `subjectId` by a controller who reads everything as it stands in the store. */
    entry(hat, subjectId, text) {
      const { flights, places, relations } = store.world();
      const versions = (xs) => Object.fromEntries(Object.entries(xs).map(([k, x]) => [k, x.version]));
      return { hat, subjectId, text, basedOn: { facts: versions((flights[subjectId] ?? places[subjectId]).facts), relations: versions(relations) } };
    },
    flightNamed: (callsign) => Object.values(store.world().flights).find(f => f.callsign === callsign),
    openTo: (hat) => Object.values(store.world().requests).filter(r => r.to === hat && (r.state === 'OPEN' || r.state === 'STANDING_BY')),
  };
  return w;
}
