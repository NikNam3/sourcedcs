// The calls a simulated pilot makes unasked (src/voices/own-calls.js; docs/adr/0196, 0214), over the real flight runtime
// (helpers/voices-kit.mjs): the first call 5 s after the frequency change, the report over a holding fix or a clearance limit.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { voicesKit } from './helpers/voices-kit.mjs';

const WEST = 'CTR_WEST', MID = 'CTR_MID';
const ROUTE = ['WESTA', 'WESTB', 'MIDAA', 'MIDBB'];
const MINUTE = 60;

/** A flight in West on its way to Mid, sent there: by a human at West, or by the automatic Center. */
async function sentOn({ humans }) {
  const k = voicesKit();
  k.signOn(...humans);
  const id = k.fly({ callsign: 'THY643', pos: WEST, route: ROUTE.slice(1), at: { lat: 35, lon: 29.3 } });
  await k.pass(3);
  return { ...k, id };
}

test('the strip handed over first, then the new Position sends the pilot to itself: read back to the old one, then the call (2-1-17)', async () => {
  const k = await sentOn({ humans: [WEST, MID] });
  const { facts } = k.flight.store.world().flights[k.id];
  Object.assign(facts.frequency, { state: 'ON_FREQUENCY', values: { position: WEST, outside: null, mode: 'CONTACT', at: null } });
  facts.control.values.holder = MID; // as after HO on a route where control moves at the accept
  assert.equal(k.type(MID, k.id, 'FC CTR_MID').ok, true);
  await k.pass(20);
  assert.deepEqual(k.texts(), ['Contact mid center, one three two point eight five, turkish six four three.',
    'Mid center, turkish six four three, flight level three five zero.']);
  assert.deepEqual(k.heard(), [120300, 132850]);
});

test('human to human: the frequency change is read back to the old Position, then the pilot calls the new one, once', async () => {
  const k = await sentOn({ humans: [WEST, MID] });
  assert.equal(k.type(WEST, k.id, 'HO CTR_MID').ok, true);
  assert.equal(k.answer(MID, k.offer(k.id).id, 'grant').ok, true);
  assert.equal(k.type(WEST, k.id, 'FC CTR_MID').ok, true);
  await k.pass(20);
  assert.deepEqual(k.texts(), ['Contact mid center, one three two point eight five, turkish six four three.',
    'Mid center, turkish six four three, flight level three five zero.']);
  assert.deepEqual(k.heard(), [120300, 132850]);
  assert.equal(k.type(MID, k.id, 'CI').ok, true);
  await k.pass(10);
  assert.equal(k.heard().length, 2, 'the confirmation is no instruction');
});

test('from the automatic Center to a human: only the first call; the other way: only the readback', async () => {
  const toHuman = await sentOn({ humans: [MID] });
  await toHuman.pass(400, () => { const o = toHuman.offer(toHuman.id); if (o?.to === MID) toHuman.answer(MID, o.id, 'grant'); });
  assert.deepEqual([...new Set(toHuman.heard())], [132850]);
  assert.match(toHuman.texts()[0], /^Mid center, turkish six four three, flight level/);

  const fromHuman = await sentOn({ humans: [WEST] });
  assert.equal(fromHuman.type(WEST, fromHuman.id, 'HO CTR_MID').ok, true);
  await fromHuman.pass(20);
  assert.equal(fromHuman.type(WEST, fromHuman.id, 'FC CTR_MID').ok, true);
  await fromHuman.pass(20);
  assert.deepEqual(fromHuman.heard(), [120300]);
});

test('a first call is dropped when the new Position confirms the flight before it is made', async () => {
  const k = await sentOn({ humans: [WEST, MID] });
  k.type(WEST, k.id, 'HO CTR_MID');
  k.answer(MID, k.offer(k.id).id, 'grant');
  k.type(WEST, k.id, 'FC CTR_MID');
  await k.pass(4);
  assert.equal(k.type(MID, k.id, 'CI').ok, true);
  await k.pass(20);
  assert.deepEqual(k.heard(), [120300]);
});

/** The aircraft climbs 6,000 ft a minute from `fromFt`, whatever its strip says: call it every quarter second. */
function climbing(k, id, fromFt) {
  const start = k.t.wall;
  return () => { k.acOf(id).levelFt = fromFt + (k.t.wall - start) / 10; };
}
const levelIn = (text) => Number(text.match(/leaving flight level (\w+) (\w+) (\w+)/).slice(1).map(w => ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'].indexOf(w)).join(''));

/** A flight in a fast climb to FL410 that was just sent to Mid; the text to speech takes 5 s a call. */
async function sentInAClimb() {
  const k = await sentOn({ humans: [WEST, MID] });
  const climb = climbing(k, k.id, 12_000);
  k.type(WEST, k.id, '410');
  k.type(WEST, k.id, 'HO CTR_MID');
  k.answer(MID, k.offer(k.id).id, 'grant');
  await k.pass(8, climb);
  k.piper.takesMs = 5000;
  k.asked.length = 0;
  k.type(WEST, k.id, 'FC CTR_MID');
  return { ...k, climb, checkIns: () => k.texts().filter(x => x.startsWith('Mid center')), saidOnMid: () => k.heard().filter(khz => khz === 132850).length };
}

test('a fast climb and a slow text to speech: the first call goes out once, on time, and its sound is made once', async () => {
  const k = await sentInAClimb();
  await k.pass(20, k.climb); // readback after 5 s of making it, first call 5 s later
  assert.equal(k.saidOnMid(), 1);
  assert.equal(k.checkIns().length, 1);
  await k.pass(30, k.climb);
  assert.deepEqual([k.saidOnMid(), k.checkIns().length], [1, 1]);
});

test('a first call that waits long for a gap says a newer altitude', async () => {
  const k = await sentInAClimb();
  await k.pass(50, () => { k.climb(); k.conns.forEach(c => c.hear(132850)); });
  assert.equal(k.saidOnMid(), 0);
  await k.pass(10, k.climb);
  assert.equal(k.saidOnMid(), 1);
  const texts = k.checkIns();
  assert.equal(texts.length, 2, 'made anew once, not every hundred feet');
  assert.ok(levelIn(texts[1]) - levelIn(texts[0]) >= 25, texts.join(' '));
});

/** A human at West with a flight 12 minutes before WESTB, told `text`. */
async function told(text, { human = true, ...options } = {}) {
  const k = voicesKit(options);
  if (human) k.signOn(WEST);
  const id = k.fly({ callsign: 'THY643', pos: WEST, route: ROUTE, at: { lat: 35, lon: 27.9 } });
  await k.pass(4);
  if (text) assert.equal(k.type(WEST, id, text).ok, true, text);
  const reports = () => k.texts().filter(t => /^Westb at/.test(t));
  return { ...k, id, reports };
}

test('over the fix of a hold: time and altitude, once however often it comes round (AIM 5-3-3 a 6)', async () => {
  const k = await told('H WESTB W 10NM EFC 1130');
  let overAt = null;
  await k.pass(14 * MINUTE, () => { if (overAt === null && k.acOf(k.id).lon > 29.87) overAt = k.t.now; });
  assert.equal(k.reports().length, 1);
  const hhmm = new Date(overAt).toISOString().slice(11, 16).replace(':', '');
  const NUMBERS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'niner'];
  assert.equal(k.reports()[0], `Westb at ${[...hhmm].map(d => NUMBERS[d]).join(' ')}, flight level three five zero, turkish six four three.`);
  assert.equal(k.type(WEST, k.id, 'H WESTB W 10NM EFC 1145').ok, true);
  await k.pass(8 * MINUTE);
  assert.equal(k.reports().length, 1, 'the hold given again is the same hold');
});

test('a report that has to wait says when and how high it was over the fix', async () => {
  const k = await told('H WESTB W 10NM EFC 1130');
  await k.pass(14 * MINUTE, () => { if (k.acOf(k.id).lon > 29.8) k.conns.forEach(c => c.hear(120300)); if (k.reports().length) k.acOf(k.id).levelFt = 33_000; });
  const [first] = k.reports();
  assert.match(first, /three five zero/);
  assert.equal(new Set(k.reports()).size, 1, 'and does not change meanwhile');
});

test('over the clearance limit the same (4-6-1), and nothing over a fix it only passes', async () => {
  const k = await told('C WESTB');
  await k.pass(14 * MINUTE);
  assert.equal(k.reports().length, 1);
  assert.ok(!k.texts().some(t => t.startsWith('Westa at')));
});

test('leaving the fix is said in the readback of what ends the hold, when it was there (a 7)', async () => {
  const k = await told('H WESTB W 10NM EFC 1130');
  await k.pass(14 * MINUTE);
  assert.equal(k.type(WEST, k.id, 'VIA MIDBB').ok, true);
  await k.pass(6);
  assert.equal(k.texts().at(-1), 'Cleared via midbb, leaving westb, turkish six four three.');
  k.type(WEST, k.id, 'VIA MIDAA MIDBB');
  await k.pass(6);
  assert.doesNotMatch(k.texts().at(-1), /leaving/);

  const early = await told('H WESTB W 10NM EFC 1130');
  await early.pass(10);
  early.type(WEST, early.id, 'VIA MIDBB');
  await early.pass(6);
  assert.equal(early.texts().at(-1), 'Cleared via midbb, turkish six four three.');
});

test('a new altitude in the hold leaves no fix', async () => {
  const k = await told('H WESTB W 10NM EFC 1130');
  await k.pass(14 * MINUTE);
  k.type(WEST, k.id, '330');
  await k.pass(6);
  assert.equal(k.texts().at(-1), 'Descend and maintain flight level three three zero, leaving flight level three five zero, turkish six four three.');
});

test('nobody there to hear it: no report, also none late', async () => {
  const k = await told('H WESTB W 10NM EFC 1130');
  k.signOff(WEST);
  await k.pass(12 * MINUTE);
  k.signOn(WEST);
  await k.pass(MINUTE);
  assert.deepEqual(k.reports(), []);
});

test('say again: the last call word for word, to whoever has the pilot, and nothing on the strip changes (P/CG SAY AGAIN)', async () => {
  const k = await sentOn({ humans: [WEST] });
  assert.equal(k.voices.repeat(k.id, [WEST]), false, 'nothing said yet');
  assert.equal(k.type(WEST, k.id, '370').ok, true);
  await k.pass(6);
  const strip = JSON.stringify(k.flight.store.world().flights[k.id].facts);
  assert.equal(k.voices.repeat(k.id, [MID]), false, 'another Position did not hear it');
  assert.equal(k.voices.repeat(k.id, [WEST]), true);
  await k.pass(6);
  assert.equal(k.texts().length, 2);
  assert.equal(k.texts()[1], k.texts()[0]);
  assert.deepEqual(k.heard(), [120300, 120300]);
  assert.equal(JSON.stringify(k.flight.store.world().flights[k.id].facts), strip);
  assert.equal(k.voices.repeat(k.id, [WEST]), true, 'and once more');
});
