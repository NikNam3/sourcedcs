// A flight made for a field, from the approach clearance to the parking place (docs/adr/0218), with a DCS that lands it: helpers/arrival-kit.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { MID, TOWER, arrivalKit, nmTo } from './helpers/arrival-kit.mjs';

const { haversineM } = createRequire(import.meta.url)('../src/geo.js');

const MINUTE = 60;
const CLEARED = 'TAC QQQQ/23';
const must = ({ ok, refusal }) => assert.ok(ok, JSON.stringify(refusal));
/** In DCS, cleared for the approach, and flown on to `nm` before the threshold. */
async function onApproach(k, nm, options) {
  const id = k.arrive(options);
  assert.ok(await k.run(2 * MINUTE, () => k.dcs.aircraft.has(`CRC-${id}`)), 'in DCS');
  await k.run(5);
  must(k.type(MID, id, CLEARED));
  assert.ok(await k.run(15 * MINUTE, () => nmTo(k.trackOf(id)) <= nm), `${nm} NM`);
  return id;
}
const refusedWith = (k, id, text) => { const { refusal } = k.type(MID, id, text); return [refusal?.refusal, refusal?.detail]; };
const landed = (k, id) => k.run(6 * MINUTE, () => k.surface(id).state === 'LANDED');
/** It climbs away on our points and flies the missed approach. */
async function goesAround(k, id, what) {
  assert.ok(await k.run(5, () => k.lateral(id) === 'MISSED_APPROACH'), `${what}: ${k.lateral(id)}`);
  assert.ok(await k.run(90, () => k.stepOf(id) === 'FLYING'), what);
  await k.run(2 * MINUTE);
  assert.ok(k.trackOf(id).alt / 0.3048 > 2500, `${what}: ${k.trackOf(id).alt / 0.3048} ft`);
  assert.equal(k.asked('break'), 1, what);
}

test('nobody at the tower: given to DCS once, it lands, taxis in and stands; ten minutes later it is gone, its strip before', async () => {
  const k = arrivalKit();
  const id = await onApproach(k, 7.1);
  assert.deepEqual([k.asked('land'), k.stepOf(id)], [0, 'FLYING']);
  await k.run(20);
  assert.deepEqual([k.asked('land'), k.stepOf(id)], [1, 'RELEASED']);
  const routes = k.asked('route');
  must(k.type(MID, id, '030')); // the strip changes
  assert.ok(await landed(k, id));
  assert.deepEqual([k.asked('land'), k.asked('route'), k.asked('break'), k.stepOf(id)], [1, routes, 0, 'ROLLING_OUT'], 'nothing more was sent');
  assert.ok(await k.run(5 * MINUTE, () => k.stepOf(id) === 'PARKED'));
  k.flight.commands.end({ hat: MID, sessionHats: [MID], subjectId: id });
  await k.run(8 * MINUTE);
  assert.ok(k.trackOf(id), 'it outlives its strip');
  assert.ok(await k.run(4 * MINUTE, () => k.dcs.aircraft.size === 0));
  assert.equal(k.trackOf(id), null);
});

test('with a tower: without its clearance it goes around at 1.5 NM, with it it lands', async () => {
  for (const isCleared of [false, true]) {
    const k = arrivalKit();
    k.signOn(TOWER);
    const id = await onApproach(k, 3);
    if (isCleared) must(k.type(TOWER, id, 'LD 23'));
    assert.ok(await k.run(2 * MINUTE, () => nmTo(k.trackOf(id)) <= 1.6));
    assert.equal(k.stepOf(id), 'RELEASED');
    if (isCleared) assert.ok(await landed(k, id)); else await goesAround(k, id, 'no clearance');
  }
});

test('too high for DCS to land it, and cleared again in the second it goes around: it begins anew at the start, and does not go around at once', async () => {
  const k = arrivalKit();
  const id = k.arrive({ levelFt: 30_000 });
  await k.run(5);
  must(k.type(MID, id, `LO ${CLEARED}`));
  assert.ok(await k.run(25 * MINUTE, () => k.lateral(id) === 'MISSED_APPROACH'));
  assert.deepEqual([k.asked('land'), k.stepOf(id)], [0, 'FLYING']);
  must(k.type(MID, id, `LO ${CLEARED}`));
  await k.run(MINUTE);
  assert.equal(k.lateral(id), 'APPROACH_CLEARED');
});

test('sent around by the tower after the release, and cleared for another approach: it lands from the second', async () => {
  const k = arrivalKit();
  k.signOn(TOWER);
  const id = await onApproach(k, 3);
  must(k.type(TOWER, id, 'LD 23'));
  must(k.type(TOWER, id, 'GA'));
  await goesAround(k, id, 'GA');
  assert.equal(k.surface(id).state, 'AIRBORNE', 'the landing clearance went with it');
  must(k.type(MID, id, `LO ${CLEARED}`));
  k.signOff(TOWER);
  k.t.wall += 20_000;
  assert.ok(await k.run(25 * MINUTE, () => k.surface(id).state === 'LANDED'));
  assert.equal(k.asked('land'), 2);
});

test('a runway that is not free: around for what stands there; what leaves in time does not matter', async () => {
  const stands = arrivalKit();
  const id = await onApproach(stands, 3);
  stands.put(900, 1200);
  await stands.run(20);
  assert.equal(stands.lateral(id), 'APPROACH_CLEARED', 'not before 1.5 NM');
  assert.ok(await stands.run(MINUTE, () => nmTo(stands.trackOf(id)) <= 1.5));
  await goesAround(stands, id, 'a truck');

  const leaves = arrivalKit();
  const other = await onApproach(leaves, 1.5);
  leaves.put(900, 1200, { kt: 15 });
  await leaves.run(5);
  leaves.take(900);
  assert.ok(await landed(leaves, other));
});

test('DCS does not take the landing: around', async () => {
  const k = arrivalKit();
  k.link.isDeafToLanding = true;
  const id = await onApproach(k, 7.1);
  await k.run(15);
  await goesAround(k, id, 'refused by DCS');
});

test('DCS says yes and does not land it: around within a minute', async () => {
  const k = arrivalKit();
  k.dcs.isFieldTaken = true;
  const id = await onApproach(k, 7.1);
  assert.ok(await k.run(MINUTE, () => k.lateral(id) === 'MISSED_APPROACH'));
  await goesAround(k, id, 'sent on a circle');
});

test('two in a row: the second is given to DCS once the first is down; too close behind it goes around', async () => {
  for (const [behindNm, lands] of [[6.5, true], [3, false]]) {
    const k = arrivalKit();
    const first = await onApproach(k, 10);
    const second = k.arrive({ callsign: 'RCH413', nm: 10 + behindNm });
    await k.run(5);
    must(k.type(MID, second, CLEARED));
    assert.ok(await landed(k, first));
    if (lands) assert.ok(await landed(k, second), `${behindNm} NM behind`);
    else assert.equal(k.lateral(second), 'MISSED_APPROACH', `${behindNm} NM behind`);
  }
});

test('a restart on short final orders nothing again', async () => {
  const k = arrivalKit();
  const id = await onApproach(k, 2);
  k.traffic.stop();
  const again = arrivalKit({ dir: k.dir, now: k.t.now, wall: k.t.wall, dcs: k.dcs });
  assert.ok(await landed(again, id));
  assert.deepEqual([again.asked('land'), again.asked('break'), again.asked('spawn')], [1, 0, 1]);
});

test('the link lost on final: no target meanwhile, nobody takes it over; down when it is back', async () => {
  const k = arrivalKit();
  const id = await onApproach(k, 3);
  k.link.up = false;
  await k.run(20);
  assert.equal(k.trackOf(id), null);
  k.link.up = true;
  assert.ok(await landed(k, id));
  assert.deepEqual([k.asked('land'), k.asked('spawn')], [1, 1]);
});

test('taken away by DCS after its landing it has arrived: not lost', async () => {
  const k = arrivalKit();
  const id = await onApproach(k, 2);
  assert.ok(await landed(k, id));
  k.traffic.unitGone(k.dcs.kill(`CRC-${id}`));
  await k.run(MINUTE);
  assert.equal(k.trackOf(id), null);
  assert.deepEqual(k.logs.filter(([m]) => /lost/.test(m)), []);
  assert.equal(k.stepOf(id), null, 'no aircraft kept');
});

test('a strip ended in the air takes its aircraft along; a player near one that stands keeps it', async () => {
  const air = arrivalKit();
  const id = await onApproach(air, 3);
  air.flight.commands.end({ hat: MID, sessionHats: [MID], subjectId: id });
  await air.run(5);
  assert.equal(air.dcs.aircraft.size, 0);

  const k = arrivalKit();
  const other = await onApproach(k, 3);
  assert.ok(await k.run(8 * MINUTE, () => k.stepOf(other) === 'PARKED'));
  k.put(901, 1500, { besideM: 500, player: 'somebody', category: 1 });
  await k.run(12 * MINUTE);
  assert.equal(k.dcs.aircraft.size, 1);
  k.take(901);
  await k.run(5);
  assert.equal(k.dcs.aircraft.size, 0);
});

test('a type whose settings do not say how it lands is made for no field', () => {
  const k = arrivalKit();
  assert.throws(() => k.arrive({ dcsType: 'A_320' }), /lands nowhere/);
  assert.ok(k.arrive({ dcsType: 'E-3A' }));
});

test('an overflight takes no approach', async () => {
  const k = arrivalKit();
  const id = k.arrive({ field: null });
  await k.run(5);
  assert.equal(k.type(MID, id, CLEARED).refusal.refusal, 'PILOT_UNABLE');
});

test('nobody clears it on: it holds at its clearance limit (AIM 5-3-8), and goes on when told', async () => {
  const k = arrivalKit();
  const id = k.arrive();
  must(k.type(MID, id, 'MIDAA'));
  const nm = () => { const [a, p] = [k.trackOf(id), k.pointOf('MIDAA')]; return haversineM(a.lat, a.lon, p.lat, p.lon) / 1852; };
  assert.ok(await k.run(40 * MINUTE, () => nm() < 2), 'at the limit');
  let farthest = 0;
  let over = 0;
  let isAway = false;
  await k.run(30 * MINUTE, () => {
    farthest = Math.max(farthest, nm());
    if (nm() > 4) isAway = true; else if (isAway && nm() < 1.5) { over += 1; isAway = false; }
    return false;
  });
  assert.ok(over >= 2 && farthest < 15, `${over} times over it, ${farthest} NM away`);
  must(k.type(MID, id, 'H090'));
  assert.ok(await k.run(10 * MINUTE, () => nm() > 20), 'on its way');
});

test('DCS does not land it on that end, with nobody in the way: from then on no approach to it is taken, one to the other end is; a new mission forgets', async () => {
  const k = arrivalKit();
  k.dcs.isFieldTaken = true;
  const id = await onApproach(k, 7.1);
  assert.ok(await k.run(MINUTE, () => k.lateral(id) === 'MISSED_APPROACH'));
  await goesAround(k, id, 'sent on a circle');
  for (const text of [`LO ${CLEARED}`, 'LO ILS QQQQ/23']) assert.deepEqual(refusedWith(k, id, text), ['UNABLE_RUNWAY', '23'], text);
  must(k.type(MID, id, 'LO ILS QQQQ/05'));
  k.traffic.missionLoaded();
  await k.run(5);
  must(k.type(MID, id, `LO ${CLEARED}`));
});

test('where it landed is open, the other end is not', async () => {
  const k = arrivalKit();
  assert.ok(await landed(k, await onApproach(k, 5.1)));
  const next = k.arrive({ callsign: 'RCH413' });
  await k.run(5);
  assert.deepEqual(refusedWith(k, next, 'LO TAC QQQQ/05'), ['UNABLE_RUNWAY', '05']);
  must(k.type(MID, next, CLEARED));
});

test('a go-around with another reason says nothing about the end: a player there, DCS not taking the order, the tower', async () => {
  const PLAYER = { besideM: 500, player: 'somebody', category: 1 };
  for (const [what, before] of [
    ['a player parked near', (k) => { k.dcs.isFieldTaken = true; k.put(901, 1500, PLAYER); }],
    ['another taxiing', (k) => { k.dcs.isFieldTaken = true; k.put(901, 1500, { besideM: 500, kt: 15, category: 1 }); }],
    ['the order failed', (k) => { k.link.isDeafToLanding = true; }],
    ['sent around', (k, id) => { must(k.type(MID, id, 'MA')); }],
  ]) {
    const k = arrivalKit();
    const id = await onApproach(k, what === 'sent around' ? 3 : 8);
    before(k, id);
    assert.ok(await k.run(3 * MINUTE, () => k.lateral(id) === 'MISSED_APPROACH'), what);
    await k.run(90);
    must(k.type(MID, id, `LO ${CLEARED}`));
  }
  const k = arrivalKit();
  k.dcs.isFieldTaken = true;
  k.put(901, 1500, { besideM: 500, category: 1 });
  const id = await onApproach(k, 7.1);
  assert.ok(await k.run(2 * MINUTE, () => k.lateral(id) === 'MISSED_APPROACH'));
  await goesAround(k, id, 'one that is parked there without a player is no reason');
  assert.deepEqual(refusedWith(k, id, `LO ${CLEARED}`), ['UNABLE_RUNWAY', '23']);
});

test('a speed until a mile of the final: kept to there through the approach clearance, then its own approach speed, and it lands (5-7-1)', async () => {
  const k = arrivalKit();
  const id = k.arrive({ nm: 14 });
  await k.run(5);
  must(k.type(MID, id, `S190 @7 ${CLEARED}`));
  const speed = () => k.record(id).facts.speed;
  assert.equal(speed().values.untilFinalNm, 7);
  assert.ok(await k.run(10 * MINUTE, () => nmTo(k.trackOf(id)) <= 7.2));
  assert.equal(speed().state, 'ASSIGNED');
  assert.ok(await k.run(20, () => speed().state === 'NONE'), 'over at 7 miles');
  assert.ok(nmTo(k.trackOf(id)) > 6.5);
  assert.ok(await landed(k, id));
});
