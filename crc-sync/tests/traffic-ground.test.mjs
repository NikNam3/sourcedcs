// Aircraft on the ground moved on our word (docs/adr/0221): arrivals to a parking place, departures from one, with nobody on, with ground control
// and tower human, and without the DCS side. The taxiways are helpers/arrivals-kit.mjs's.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrivalsKit, GROUND_FIELD, TAXIWAYS, nm } from './helpers/arrivals-kit.mjs';
import { voicesKit } from './helpers/voices-kit.mjs';
import { answer } from './helpers/plan-link-kit.mjs';

const HOUR = 3600;
const fields = [GROUND_FIELD];
const must = (out) => { assert.ok(out.ok, JSON.stringify(out.refusal)); return out; };
const why = (k, id) => JSON.stringify([k.typed(id), k.refused(), k.record(id)?.facts.surface, k.record(id)?.facts.clearance.state, k.record(id)?.facts.control, k.aircraft(id)?.step, k.aircraft(id)?.ground, k.logs.slice(-6)]);
const surface = (k, id) => k.record(id).facts.surface;
const stepOf = (k, id) => k.aircraft(id)?.step.name ?? null;

/** The kit with a SOT that takes the plans the traffic files; none is posted before there are `postsAt`. */
function groundKit({ postsAt = 1, most = 1, ...options } = {}) {
  const plans = [];
  const sot = { send: async (domain, item, body) => {
    if (body.op === 'file') { plans.push({ id: plans.length + 1, equipment: '', status: 'submitted', submittedAt: new Date(k.t.wall).toISOString(), ...body.plan }); if (plans.length >= postsAt) k.flight.planLink.onPlans(answer(...plans)); }
    return { ok: true, seq: plans.length };
  } };
  const departures = [{ field: 'QQQQ', perHour: 6, most, types: ['C17'], to: ['ZZZZ'] }];
  const k = arrivalsKit({ fields, perHour: {}, departures, sot, wall: Date.UTC(2026, 11, 26, 10, 0), ...options });
  return { ...k, plans };
}
async function departure(k) {
  let id = null;
  assert.ok(await k.run(HOUR, () => { id = k.active()[0]?.id ?? null; return id !== null && k.aircraft(id) !== null; }), JSON.stringify([k.plans, k.logs]));
  return id;
}
const until = async (k, id, s, done, what) => assert.ok(await k.run(s, done), `${what}: ${why(k, id)}`);

test('nobody on: it is cleared, taxis, takes off and flies on with the Center', async () => {
  const k = groundKit();
  const id = await departure(k);
  assert.equal(stepOf(k, id), 'COLD');
  await until(k, id, 1200, () => surface(k, id).state === 'AIRBORNE', 'airborne');
  await until(k, id, 300, () => stepOf(k, id) === 'FLYING', 'on our points');
  assert.equal(k.aircraft(id).ground, null);
  await until(k, id, 600, () => k.record(id).facts.control.values.holder === 'CTR_MID', 'with the Center');
  await until(k, id, 1800, () => k.trackOf(id).alt / 0.3048 > 15_000, 'climbs');
  assert.deepEqual(k.refused(), []);
});

test('a human at every Position of the field: it does only what it is told', async () => {
  const k = groundKit();
  k.signOn('QCD', 'QGC', 'QLC', 'QAP');
  const id = await departure(k);
  await k.run(120);
  assert.equal(stepOf(k, id), 'COLD', why(k, id));
  must(k.type('QCD', id, 'C'));
  await until(k, id, 30, () => stepOf(k, id) === 'TAXIING_OUT', 'engines started');
  const { lat, lon } = k.trackOf(id);
  await k.run(120);
  assert.ok(nm(k.trackOf(id), { lat, lon }) < 0.001, 'it waits for its taxi clearance');
  assert.equal(k.type('QGC', id, 'T Z 23').refusal.refusal, 'UNABLE_TAXI');
  must(k.type('QGC', id, 'T A B 23'));
  await until(k, id, 400, () => surface(k, id).state === 'HOLDING_SHORT', 'short of the runway');
  await k.run(60);
  assert.equal(k.trackOf(id).groundSpeed ?? 0, 0);
  must(k.type('QLC', id, 'W 23'));
  await k.run(60);
  assert.notEqual(surface(k, id).state, 'AIRBORNE');
  must(k.type('QLC', id, 'TO 23'));
  await until(k, id, 120, () => surface(k, id).state === 'AIRBORNE', 'airborne');
});

test('an arrival taxis to a parking place that is free, stands there and is taken away', async () => {
  const k = arrivalsKit({ fields, perHour: { QQQQ: 1 } });
  let id = null;
  assert.ok(await k.run(3 * HOUR, () => { id = k.active()[0]?.id ?? null; return id !== null && stepOf(k, id) === 'TAXIING_IN'; }), JSON.stringify(k.logs));
  const spot = TAXIWAYS.spots.find(s => s.id === k.aircraft(id).ground.spot);
  assert.ok(await k.run(1200, () => stepOf(k, id) === 'PARKED'), why(k, id));
  assert.ok(nm(k.aircraft(id), spot) * 1852 < 5, why(k, id));
});

test('DCS has its parking places numbered anew: nobody is moved, arrivals as before, no departures', async () => {
  const k = groundKit();
  const right = [...k.dcs.places];
  k.dcs.places.splice(0, right.length, ...right.map(([id, ...at], i) => [right[(i + 1) % right.length][0], ...at]));
  await k.run(1800);
  assert.equal(k.active().length, 0, JSON.stringify(k.logs));
  assert.ok(k.logs.some(([text]) => /other parking places/.test(text)), JSON.stringify(k.logs));
});

test('a place DCS says is taken is not asked for; one it silently swaps for another: taken away, and the next comes elsewhere', async () => {
  const usual = groundKit();
  const first = usual.aircraft(await departure(usual)).ground.spot;
  const k = groundKit();
  k.dcs.places.find(([id]) => id === first).push(false);
  const second = k.aircraft(await departure(k)).ground.spot;
  assert.notEqual(second, first);

  const m = groundKit();
  m.dcs.putsInto[first] = second;
  const id = await departure(m);
  await until(m, id, 60, () => m.record(id).life.state !== 'ACTIVE', 'taken away');
  assert.ok(m.logs.some(([text]) => /another parking place/.test(text)), JSON.stringify(m.logs));
  const next = await departure(m);
  assert.notEqual(m.aircraft(next).ground.spot, first);
  await until(m, next, 1200, () => surface(m, next).state === 'AIRBORNE', 'the next takes off');
});

test('two strips posted at the same moment, as after a mission load: each aircraft gets a parking place of its own', async () => {
  const k = groundKit({ postsAt: 2, most: 3 });
  assert.ok(await k.run(HOUR, () => k.active().filter(f => k.aircraft(f.id)).length === 2), JSON.stringify([k.plans, k.logs]));
  const spots = k.active().map(f => k.aircraft(f.id).ground.spot);
  assert.notEqual(spots[0], spots[1]);
  await k.run(60);
  assert.ok(!k.logs.some(([text]) => /another parking place/.test(text)), JSON.stringify(k.logs));
});

test('without the DCS side: arrivals as before, no departures', async () => {
  const k = groundKit({ perHour: { QQQQ: 1 } });
  k.dcs.hook.isUp = false;
  let landed = null;
  assert.ok(await k.run(3 * HOUR, () => { landed = k.active().find(f => stepOf(k, f.id) === 'PARKED')?.id ?? landed; return landed !== null; }), JSON.stringify(k.logs));
  assert.equal(k.aircraft(landed)?.ground ?? null, null);
  assert.deepEqual(k.plans, []);
});

test('DCS takes off from the other end only: nobody goes there, and the pilot turns it down', async () => {
  const k = groundKit();
  const far = TAXIWAYS.nodes[4];
  k.dcs.hook.takesOffAt = { lat: far[0], lon: far[1] };
  k.signOn('QCD', 'QGC', 'QLC', 'QAP');
  const id = await departure(k);
  must(k.type('QCD', id, 'C'));
  await k.run(60);
  assert.equal(k.type('QGC', id, 'T A B 23').refusal.refusal, 'UNABLE_RUNWAY');
  must(k.type('QGC', id, 'T A D 05'));
  await until(k, id, 600, () => surface(k, id).state === 'HOLDING_SHORT', 'short of 05');
  assert.equal(surface(k, id).values.runwayEnd, 'QQQQ/05');
});

test('the same with nobody on: the pilot takes the other end by itself', async () => {
  const k = groundKit();
  const far = TAXIWAYS.nodes[4];
  k.dcs.hook.takesOffAt = { lat: far[0], lon: far[1] };
  const id = await departure(k);
  await until(k, id, 1500, () => k.aircraft(id)?.step.name === 'FLYING', 'away');
});

test('ground control names the parking place: it goes there, and is unable one that is taken, unknown or on no such way', async () => {
  const k = groundKit({ perHour: { QQQQ: 3 }, departures: [] });
  k.signOn('QGC');
  let id = null;
  assert.ok(await k.run(3 * HOUR, () => { id = k.active()[0]?.id ?? null; return id !== null && stepOf(k, id) === 'TAXIING_IN'; }), JSON.stringify(k.logs));
  const own = k.aircraft(id).ground.spot;
  const { lat, lon } = TAXIWAYS.spots[own === 4 ? 2 : 3];
  const to = own === 4 ? '3' : '4';
  const taken = TAXIWAYS.spots.find(s => ![own, Number(to)].includes(s.id));
  k.trackStore.update({ id: 'parked', callsign: 'P', type: 'C-17A', category: 1, coalition: 2, player: null, lat: taken.lat, lon: taken.lon, alt: 30.48, heading: 0, course: 0, groundSpeed: 0 });
  await k.run(2);
  const unable = (text) => k.type('QGC', id, text).refusal;
  assert.deepEqual([unable(`T A PRK ${taken.name}`).refusal, unable('T A PRK 99').refusal, unable(`T Z PRK ${to}`).refusal], ['UNABLE_STAND', 'UNABLE_STAND', 'UNABLE_TAXI']);
  must(k.type('QGC', id, `T A PRK ${to}`));
  assert.equal(surface(k, id).values.stand, to);
  await k.run(3);
  assert.equal(k.aircraft(id).ground.spot, Number(to), why(k, id));
  let at = null;
  await until(k, id, 1500, () => { at = k.trackOf(id) ?? at; return stepOf(k, id) === 'PARKED' || k.record(id).life.state !== 'ACTIVE'; }, 'parks');
  assert.ok(nm(at, { lat, lon }) * 1852 < 10, `${nm(at, { lat, lon }) * 1852} m from it`);
});

test('hold position stops it, continue taxiing lets it go on', async () => {
  const k = groundKit();
  k.signOn('QCD', 'QGC', 'QLC', 'QAP');
  const id = await departure(k);
  must(k.type('QCD', id, 'C'));
  await k.run(30);
  must(k.type('QGC', id, 'T A B 23'));
  await until(k, id, 60, () => (k.trackOf(id)?.groundSpeed ?? 0) > 2, 'rolls');
  must(k.type('QGC', id, 'HP'));
  await k.run(30);
  assert.equal(k.trackOf(id).groundSpeed ?? 0, 0, why(k, id));
  must(k.type('QGC', id, 'X HP'));
  await until(k, id, 60, () => (k.trackOf(id)?.groundSpeed ?? 0) > 2, 'rolls again');
});

test('arrivals and departures together for four hours: nobody meets on the ground, everybody gets away', async () => {
  const k = groundKit({ perHour: { QQQQ: 3 }, departures: [{ field: 'QQQQ', perHour: 3, most: 2, types: ['C17', 'C130'], to: ['ZZZZ'] }] });
  let near = Infinity; let off = 0; const flown = new Set();
  await k.run(4 * HOUR, () => {
    const down = [...k.dcs.aircraft.values()].filter(a => a.alt < 31);
    for (const [i, a] of down.entries()) for (const b of down.slice(i + 1)) near = Math.min(near, nm(a, b) * 1852);
    for (const f of k.active()) if (f.facts.surface.state === 'AIRBORNE' && f.facts.surface.values.departedFrom && !flown.has(f.id)) { flown.add(f.id); off += 1; }
    return false;
  });
  assert.ok(near > 40, `${near} m apart; ${JSON.stringify(k.logs.slice(-8))}`);
  assert.ok(off >= 5, `${off} took off of ${k.plans.length}; ${JSON.stringify([k.logs.slice(-8), k.refused().slice(-5)])}`);
});

test('a restart of crc-sync while one taxis: it goes on', async () => {
  const k = groundKit();
  const id = await departure(k);
  await until(k, id, 300, () => (k.trackOf(id)?.groundSpeed ?? 0) > 2, 'rolls');
  assert.equal(stepOf(k, id), 'TAXIING_OUT');
  k.traffic.stop();
  const again = arrivalsKit({ fields, perHour: {}, dir: k.dir, now: k.t.now, wall: k.t.wall, dcs: k.dcs });
  await until(again, id, 1200, () => surface(again, id).state === 'AIRBORNE', 'airborne');
});

test('the pilot asks for its clearance, to taxi and for the runway, and reads back what it is told', async () => {
  let k;
  const plans = [];
  const sot = { send: async (_d, _i, body) => { if (body.op === 'file') { plans.push({ id: 1, equipment: '', status: 'submitted', submittedAt: new Date(k.t.wall).toISOString(), ...body.plan }); k.flight.planLink.onPlans(answer(...plans)); } return { ok: true, seq: 1 }; } };
  const departures = [{ field: 'QQQQ', perHour: 6, most: 1, types: ['C17'], to: ['ZZZZ'] }];
  const frequencies = { CTR_WEST: [120.3], CTR_MID: [132.85], CTR_EAST: [277.8], CTR_NORTH: [], QCD: [121.7], QGC: [121.9], QLC: [118.1], QAP: [119.1] };
  k = voicesKit({ kit: (o) => arrivalsKit({ fields, perHour: {}, departures, sot, wall: Date.UTC(2026, 11, 26, 10, 0), ...o }), frequencies });
  k.signOn('QCD', 'QGC', 'QLC', 'QAP');
  const id = await departure(k);
  const saysWithin = async (s, what) => { const from = k.asked.length; for (let i = 0; i < s; i += 1) { await k.pass(1); if (k.texts().slice(from).some(t => what.test(t))) return; } assert.fail(`${what}: ${JSON.stringify(k.texts())} ${why(k, id)}`); };
  await saysWithin(60, /ready to copy/i);
  must(k.type('QCD', id, 'C'));
  await saysWithin(30, /cleared to zulu zulu zulu zulu as filed, squawk [a-z ]+, request altitude, ascot/i);
  must(k.type('QCD', id, '060'));
  await saysWithin(30, /climb and maintain six thousand/i);
  must(k.type('QCD', id, 'HO QGC'));
  must(k.answer('QGC', k.offer(id).id, 'grant'));
  await saysWithin(150, /ready to taxi/i);
  must(k.type('QGC', id, 'T A B 23'));
  await saysWithin(30, /taxi via alfa, bravo, hold short of runway two three/i);
  must(k.type('QGC', id, 'HO QLC'));
  must(k.answer('QLC', k.offer(id).id, 'grant'));
  await saysWithin(400, /ready for departure/i);
  must(k.type('QLC', id, 'W 23'));
  await saysWithin(30, /line up and wait/i);
  must(k.type('QLC', id, 'TO 23 QAP'));
  must(k.answer('QAP', k.offer(id).id, 'grant'));
  await saysWithin(30, /cleared for takeoff, contact invented departure/i);
  await saysWithin(120, /invented departure, ascot [a-z ]+, leaving [a-z ]+, climbing to six thousand/i);
  assert.equal(surface(k, id).state, 'AIRBORNE', 'not from the runway');
  assert.equal(k.texts().filter(t => /^invented (departure|approach)/i.test(t)).length, 1, JSON.stringify(k.texts()));
});
