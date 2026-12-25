// The controllers and what they do. At Incirlik they make a strip for every sortie, then type whatever crc-sync says is valid
// (flight-suggest), answer requests, undo and mark strips, at random: no ATC rule is in here. At the Centers they work the
// overflights as the automatic Center does, but over the wire. All of them lose their connection now and then.
import { createRequire } from 'node:module';
import { createClient, newStore } from './client.mjs';

const require = createRequire(import.meta.url);
const { createAutomation } = require('../../src/automation/index.js');
const { fixAt } = require('../../src/flight-runtime/track-geometry.js');

const HOME = 'INCIRLIK';
const CREW = [
  ['GROUND', { [HOME]: ['CD', 'GC'] }],
  ['TOWER', { [HOME]: ['LC'] }],
  ['APPROACH', { [HOME]: ['AP', 'PAR'] }],
  ['CENTER-A', { C_WEST: ['CTR_WEST'], C_MID: ['CTR_MID'] }],
  ['CENTER-B', { C_EAST: ['CTR_EAST'], C_NORTH: ['CTR_NORTH'] }],
];
const ACT_EVERY_S = 10;       // a controller at Incirlik does something this often
const DROP_EVERY_MIN = 25;    // a connection is lost
const LOSE_EVERY_MIN = 30;    // one delta does not arrive
const SHORT_S = 5;            // back inside the sign-on grace
const LONG_S = 60;            // signed off by then
const COLOURS = ['yellow', 'red', null];

export async function createCrew({ world, random, sorties }) {
  const clients = [];
  for (const [name, hats] of CREW) clients.push(createClient({ world, name, hats, store: await newStore() }));
  const [ground] = clients;
  const local = clients.filter(c => c.hats.every(h => world.app.flight.directory.facilityOf(h) === HOME));
  const centers = clients.filter(c => !local.includes(c));
  const backAt = new Map(); // client -> when it connects again
  const orphans = new Set(); // flight ids of sorties that left, whose strip is still there
  const counts = {};
  const count = (what) => { counts[what] = (counts[what] ?? 0) + 1; };

  /** A strip for a new sortie, and the sortie. */
  function launch() {
    if (!ground.connected()) return;
    const callsign = sorties.due();
    if (callsign === null) return;
    const ack = ground.ask('flight-create', { hat: 'CD', callsign, rules: 'IFR', airborne: false, aircraft: { type: 'F16' } });
    if (!ack.ok) { count('create refused'); return; }
    const strip = ground.store.flightRecords().find(f => f.callsign === callsign && f.life.state === 'ACTIVE');
    if (!strip) { count('created unseen'); return; } // the check of the clients says so too
    sorties.launch(callsign, strip.id);
    count('created');
  }

  /** The strips of the sorties that left are ended by whoever holds them, else by anyone who sees them. */
  function clearAway() {
    const { flights } = world.app.flight.store.world();
    for (const id of orphans) {
      if (flights[id]?.life.state !== 'ACTIVE') { orphans.delete(id); continue; }
      const { holder } = flights[id].facts.control.values;
      for (const c of clients.filter(x => x.connected() && x.store.flightRecord(id))) {
        const hat = c.hats.includes(holder) ? holder : c.hats[0];
        if (c.ask('flight-end', { hat, subjectId: id }).ok) { count('ended'); break; }
      }
    }
  }

  const mine = (c) => c.store.flightRecords().filter(f => f.life.state === 'ACTIVE' && !f.callsign.startsWith('sim') && sorties.all().some(a => a.flightId === f.id));

  /** One random thing at Incirlik. */
  function act(c) {
    const strips = mine(c);
    if (strips.length === 0) return;
    const strip = random.pick(strips);
    const hat = random.pick(c.hats);
    const asked = c.store.openRequestsFor(strip.id).filter(r => c.hats.includes(r.to));
    if (asked.length > 0 && random.chance(0.6)) {
      const r = random.pick(asked);
      count(c.ask('flight-answer', { hat: r.to, requestId: r.id, answer: random.chance(0.8) ? 'grant' : 'unable' }).ok ? 'answered' : 'answer refused');
      return;
    }
    if (random.chance(0.1)) { count(c.ask('flight-undo', { hat, subjectId: strip.id }).ok ? 'undone' : 'undo refused'); return; }
    if (random.chance(0.1)) { count(c.ask('flight-view', { hat, subjectId: strip.id, colour: random.pick(COLOURS) }).ok ? 'marked' : 'mark refused'); return; }
    const said = c.ask('flight-suggest', { hat, subjectId: strip.id });
    const words = said.type === 'flight-suggestions' ? said.parts.flatMap(p => p.words).filter(w => !w.open) : [];
    if (words.length > 0) count(c.type(hat, strip.id, random.pick(words).text).ok ? 'typed' : 'entry refused');
  }

  /** The Centers' humans: the automatic Center's duties, its acts sent over the wire by whoever holds the Position. */
  function centerDuties() {
    const { flight, traffic, missionClock } = world.app;
    const by = (hat) => centers.find(c => c.connected() && c.hats.includes(hat));
    const overWire = (send) => ({ hat, ...a }) => { const ack = send(by(hat), hat, a); return ack.ok ? { ok: true } : { ok: false, refusal: { refusal: ack.refusal.code } }; };
    return createAutomation({
      whoWorks: (pos) => (traffic.whoWorks(pos) === 'HUMAN' && by(pos) ? 'AUTOMATIC' : 'NOBODY'),
      commands: {
        enter: overWire((c, hat, a) => c.type(hat, a.subjectId, a.text)),
        answer: overWire((c, hat, a) => c.ask('flight-answer', { hat, requestId: a.requestId, answer: a.answer })),
        end: overWire((c, hat, a) => c.ask('flight-end', { hat, subjectId: a.subjectId })),
      },
      lookupsFor: flight.lookupsFor, store: flight.store, pointOf: (name) => fixAt(flight.pointIndex(), name), areas: flight.lookupsFor.areas,
      lostS: () => null, clock: missionClock, log: { warn() {} },
    });
  }

  function connections() {
    for (const c of clients) {
      if (!c.connected()) {
        if (Date.now() >= backAt.get(c)) c.connect();
      } else if (random.chance(1 / (DROP_EVERY_MIN * 60))) {
        c.disconnect();
        backAt.set(c, Date.now() + (random.chance(0.5) ? SHORT_S : LONG_S) * 1000);
        count('connection lost');
      } else if (random.chance(1 / (LOSE_EVERY_MIN * 60))) { c.loseNext = true; count('delta lost'); }
    }
  }

  let duties = null;
  return {
    clients, counts,
    /** Everyone connects: at the start and after a restart. */
    arrive() { for (const c of clients) if (!c.connected()) c.connect(); duties = centerDuties(); },
    leave() { for (const c of clients) if (c.connected()) c.disconnect(); },
    /** One second of work. */
    second(round) {
      for (const a of sorties.fly(1)) orphans.add(a.flightId);
      connections();
      launch();
      if (round % 30 === 0) clearAway();
      for (const c of local) if (c.connected() && random.chance(1 / ACT_EVERY_S)) act(c);
      duties.tick();
    },
    orphans: () => orphans.size,
  };
}
