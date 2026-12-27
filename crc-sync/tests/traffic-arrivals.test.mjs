// Arrivals by themselves (docs/adr/0218): from the outer edge to the parking place, worked by the automatic Center or by who is there; helpers/arrivals-kit.mjs.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrivalsKit, FIELDS, nm } from './helpers/arrivals-kit.mjs';

const MINUTE = 60;
const HOUR = 3600;
const FT = 0.3048;
const must = ({ ok, refusal }) => assert.ok(ok, JSON.stringify(refusal));
const why = (k, id) => JSON.stringify([k.typed(id), k.refused(), k.record(id)?.facts.lateral, k.logs.slice(-5)]);
const seen = new WeakMap();
/** The next new arrival. */
async function arrival(k) {
  const known = seen.get(k) ?? new Set();
  seen.set(k, known);
  let id = null;
  assert.ok(await k.run(3 * HOUR, () => { id = k.active().find(f => !known.has(f.id))?.id ?? null; return id !== null; }), JSON.stringify(k.logs));
  known.add(id);
  return id;
}
const stateOf = (k, id, fact) => k.record(id).facts[fact].state;
const holderOf = (k, id) => k.record(id).facts.control.values.holder;
const isEnded = (k, id) => k.record(id)?.life.state !== 'ACTIVE';
const until = async (k, id, s, done, what) => assert.ok(await k.run(s, done), `${what}: ${why(k, id)}`);
const texts = (k, id) => k.typed(id).map(([, text]) => text);

test('nobody on: it comes down, is cleared for the approach, lands and its strip ends', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 1 } });
  const id = await arrival(k);
  let isLanded = false;
  await until(k, id, 2 * HOUR, () => { isLanded ||= stateOf(k, id, 'surface') === 'LANDED'; return isEnded(k, id); }, 'ended');
  assert.ok(isLanded, why(k, id));
  assert.equal(k.record(id).facts.clearance.values.destination, 'QQQQ');
  assert.deepEqual(k.refused(), []);
  assert.ok(!texts(k, id).some(t => t.startsWith('H ')), `alone it need not hold: ${why(k, id)}`);
  assert.deepEqual(texts(k, id).slice(-3), ['040', 'QALOO LO ILS QQQQ/23', 'end']);
});

test('a Center human, nobody else: it is handed over and cleared by that human alone, and lands with nobody at the tower', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 1 }, seed: 4 });
  k.signOn('CTR_MID');
  const id = await arrival(k);
  assert.notEqual(holderOf(k, id), 'CTR_MID', 'it starts in an automatic Center');
  await until(k, id, HOUR, () => k.offer(id)?.to === 'CTR_MID', 'offered to the human');
  must(k.answer('CTR_MID', k.offer(id).id, 'grant'));
  await until(k, id, 10 * MINUTE, () => stateOf(k, id, 'frequency') === 'SENT', 'sent');
  must(k.type('CTR_MID', id, 'CI'));
  must(k.type('CTR_MID', id, '040'));
  const typed = k.typed(id).length;
  await until(k, id, 30 * MINUTE, () => k.trackOf(id).alt / FT < 5000, 'down');
  assert.equal(k.typed(id).length, typed, 'nobody else typed on it');
  must(k.type('CTR_MID', id, 'QALOO LO ILS QQQQ/23'));
  await until(k, id, 40 * MINUTE, () => stateOf(k, id, 'surface') === 'LANDED', 'landed');
  assert.equal(holderOf(k, id), 'CTR_MID', 'the strip stays the human\'s to end');
});

test('a human approach is offered it, not cleared by the Center; a human tower alone is given it on the approach', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 1 } });
  k.signOn('QAP');
  const id = await arrival(k);
  await until(k, id, HOUR, () => k.offer(id)?.to === 'QAP', 'offered to approach');
  assert.equal(stateOf(k, id, 'lateral'), 'ROUTE', why(k, id));

  const t = arrivalsKit({ perHour: { QQQQ: 1 } });
  t.signOn('QLC');
  const other = await arrival(t);
  await until(t, other, 2 * HOUR, () => t.offer(other)?.to === 'QLC', 'offered to the tower');
  assert.equal(stateOf(t, other, 'lateral'), 'APPROACH_CLEARED');
  must(t.answer('QLC', t.offer(other).id, 'grant'));
  await until(t, other, 2 * MINUTE, () => t.record(other).facts.frequency.values.position === 'QLC', 'sent to the tower');
  must(t.type('QLC', other, 'CI'));
  must(t.type('QLC', other, 'LD 23'));
  await until(t, other, 15 * MINUTE, () => stateOf(t, other, 'surface') === 'LANDED', 'landed');
});

test('approach leaves with the flight on its strip: the Center brings it in', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 1 } });
  k.signOn('QAP');
  const id = await arrival(k);
  await until(k, id, HOUR, () => k.offer(id)?.to === 'QAP', 'offered');
  must(k.answer('QAP', k.offer(id).id, 'grant'));
  await until(k, id, 5 * MINUTE, () => stateOf(k, id, 'frequency') === 'SENT', 'sent');
  must(k.type('QAP', id, 'CI'));
  assert.equal(holderOf(k, id), 'QAP');
  k.signOff('QAP');
  await until(k, id, HOUR, () => isEnded(k, id), 'ended');
  assert.equal(stateOf(k, id, 'surface'), 'LANDED');
});

test('the runway in use refused by DCS: it goes to the other end', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 1 } });
  const id = await arrival(k);
  await until(k, id, 2 * HOUR, () => stateOf(k, id, 'lateral') === 'APPROACH_CLEARED', 'cleared');
  k.dcs.isFieldTaken = true;
  await until(k, id, HOUR, () => stateOf(k, id, 'lateral') === 'MISSED_APPROACH', 'refused');
  assert.ok(k.logs.some(l => /goes around/.test(JSON.stringify(l)) && /DCS_LEFT_THE_APPROACH/.test(JSON.stringify(l))), JSON.stringify(k.logs.slice(-6)));
  const [, said] = k.logs.find(l => /goes around/.test(JSON.stringify(l)));
  assert.ok(Number.isFinite(said.aboveGlidepathFt) && Number.isFinite(Number(said.rightNm)), JSON.stringify(said));
  k.dcs.isFieldTaken = false;
  await until(k, id, HOUR, () => isEnded(k, id), 'ended');
  assert.equal(stateOf(k, id, 'surface'), 'LANDED');
  assert.ok(texts(k, id).at(-2).endsWith('QQQQ/05'), why(k, id));
});

test('twice around with nobody sending it: it leaves the way it came, and its strip with it', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 1 } });
  const id = await arrival(k);
  k.dcs.isFieldTaken = true;
  await until(k, id, 6 * HOUR, () => isEnded(k, id), 'ended');
  assert.equal(stateOf(k, id, 'surface'), 'AIRBORNE');
  const cleared = texts(k, id).filter(t => / (LO|HI) /.test(t)).map(t => t.split(' ')[1]);
  assert.deepEqual(cleared, ['LO', 'HI'], `after a go-around from the start fix farther out: ${why(k, id)}`);
});

test('twice around, and the start of the approach was its only fix: it leaves over an exit, it does not circle there', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 1 } });
  const id = await arrival(k);
  await until(k, id, HOUR, () => holderOf(k, id) === 'CTR_MID', 'in the Center of the field');
  k.signOn('CTR_MID');
  must(k.type('CTR_MID', id, 'C VIA QALOO'));
  must(k.type('CTR_MID', id, 'C QALOO'));
  k.signOff('CTR_MID');
  k.dcs.isFieldTaken = true;
  await until(k, id, 5 * HOUR, () => isEnded(k, id), 'ended');
  assert.equal(stateOf(k, id, 'surface'), 'AIRBORNE');
  assert.ok(!texts(k, id).includes('VIA QALOO'), why(k, id));
});

test('two at once: the second holds or waits above, one on the approach at a time', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 12 }, seed: 3 });
  let most = 0;
  let together = 0;
  await k.run(3 * HOUR, () => {
    const on = k.active().filter(f => f.facts.lateral.state === 'APPROACH_CLEARED' && f.facts.surface.state !== 'LANDED').length;
    most = Math.max(most, on);
    together = Math.max(together, k.active().length);
    return false;
  });
  assert.ok(together >= 2, String(together));
  assert.equal(most, 1);
  assert.deepEqual(k.refused(), []);
});

test('twelve busy hours: near the field no two are nearer than 5 NM with less than 1,000 ft between them (7110.65 4-5-1, 5-5-4)', async () => {
  for (const seed of [8, 21]) {
    const k = arrivalsKit({ perHour: { QQQQ: 6 }, stepS: 5, seed });
    const close = new Set();
    await k.run(12 * HOUR, () => {
      const near = k.active().filter(f => f.facts.surface.state !== 'LANDED').map(f => ({ ...k.trackOf(f.id), callsign: f.callsign })).filter(t => nm(t, FIELDS[0].at) < 40);
      for (const a of near) for (const b of near) if (a.callsign < b.callsign && nm(a, b) < 5 && Math.abs(a.alt - b.alt) / FT < 950) close.add(`${a.callsign} ${b.callsign}`);
      return false;
    });
    assert.deepEqual([...close], [], `seed ${seed}`);
  }
});

test('two fields, each its own; one without a chart is logged once and gets none', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 4, RRRR: 4 } });
  const to = new Set();
  await k.run(2 * HOUR, () => { k.active().forEach(f => to.add(f.facts.clearance.values.destination)); return to.size === 2; });
  assert.deepEqual([...to].sort(), ['QQQQ', 'RRRR']);

  const one = arrivalsKit({ perHour: { QQQQ: 4, RRRR: 4 }, without: ['RRRR'] });
  await one.run(2 * HOUR, () => { one.active().forEach(f => assert.equal(f.facts.clearance.values.destination, 'QQQQ')); return false; });
  assert.deepEqual(one.logs.filter(([m]) => m === 'no arrivals').map(([, d]) => d.field), ['RRRR']);
});

test('about as many an hour as asked, none as shipped', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 2 }, stepS: 5 });
  const made = new Set();
  await k.run(12 * HOUR, () => { k.active().forEach(f => made.add(f.id)); return false; });
  assert.ok(made.size >= 18 && made.size <= 28, String(made.size));
});

test('a fighter comes the same way, with its own numbers: the high start, its speeds, its kind of callsign', async () => {
  const k = arrivalsKit({ perHour: { QQQQ: 2 }, types: ['F16'] });
  for (let i = 0; i < 2; i++) {
    const id = await arrival(k);
    assert.match(k.record(id).callsign, /^VIPER\d{2}$/);
    await until(k, id, 2 * HOUR, () => stateOf(k, id, 'surface') === 'LANDED', 'landed');
    assert.ok(texts(k, id).some(t => t.includes(' HI ')), why(k, id));
  }
  assert.deepEqual(k.refused(), []);
});
