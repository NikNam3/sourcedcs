// The automatic Center (src/automation/), over the real flight store, lookups, bindings and commands, with four invented
// Centers and aircraft that fly what their strips say (helpers/centers-kit.mjs). Each test lists the acts in order.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { flyingKit } from './helpers/centers-kit.mjs';

const require = createRequire(import.meta.url);
const { createAutomation } = require('../src/automation/index.js');

const WEST = 'CTR_WEST';
const MID = 'CTR_MID';
const EAST = 'CTR_EAST';
const NORTH = 'CTR_NORTH';
const ROUTE = ['WESTA', 'WESTB', 'MIDAA', 'MIDBB', 'EASTA', 'OUTER'];
const ACROSS = Object.freeze({ pos: WEST, route: ROUTE, at: { lat: 35, lon: 27.5 } });
const HOLD = /^H WESTB W 10NM EFC \d{4}$/;
const MINUTE = 60;

const facts = (k, id) => k.record(id).facts;
const holder = (k, id) => facts(k, id).control.values.holder;
const texts = (k) => k.acts.map(([, what]) => what);
/** The acts of a handoff nobody delays. */
const handoff = (from, to) => [[from, `HO ${to}`], [to, 'grant'], [from, `FC ${to}`], [to, 'CI']];
/** Nothing it typed was refused, above all no path change under an open offer (5-4-5 b). */
const clean = (k) => assert.deepStrictEqual(k.refusals(), []);

test('accepted at once: HO, contact, CI at the next Center, and it holds control', () => {
  const k = flyingKit();
  const id = k.fly(ACROSS);
  assert.ok(k.run(20 * MINUTE, () => holder(k, id) === MID));
  assert.deepStrictEqual(k.acts, handoff(WEST, MID));
  assert.equal(facts(k, id).lateral.state, 'ROUTE');
  k.acts.length = 0;
  assert.ok(k.run(40 * MINUTE, () => holder(k, id) === EAST), 'and so on over the next boundary');
  assert.deepStrictEqual(texts(k), [`HO ${EAST}`, 'grant', `FC ${EAST}`, 'CI']);
  clean(k);
});

test('a whole crossing is four acts a boundary and no more; a fix is never flown back to', () => {
  const k = flyingKit();
  const id = k.fly(ACROSS);
  let lon = 0;
  assert.ok(k.run(90 * MINUTE, () => {
    assert.ok(k.acOf(id).lon > lon, `back at ${k.acOf(id).lon}`);
    lon = k.acOf(id).lon;
    return lon > 39.5;                   // past OUTER, its last fix
  }));
  assert.deepStrictEqual(k.acts, [...handoff(WEST, MID), ...handoff(MID, EAST)]);
  clean(k);
});

test('a human\'s direct to the last fix, well before the next boundary: flown over, straight on, handed off as ever', () => {
  const k = flyingKit();
  k.signOn(WEST);
  const id = k.fly({ ...ACROSS, route: ['WESTA', 'WESTB', 'MIDAA'] });
  k.run(MINUTE);
  assert.equal(k.type(WEST, id, 'DCT MIDAA').ok, true);
  k.signOff(WEST);
  assert.ok(k.run(80 * MINUTE, () => k.acOf(id).lon > 37));
  assert.deepStrictEqual(k.acts, [...handoff(WEST, MID), ...handoff(MID, EAST)]);
  assert.equal(facts(k, id).lateral.state, 'ROUTE');
  clean(k);
});

test('no answer: withdraw, hold at the last fix, HO again; accepted: VIA … CW, contact', () => {
  const k = flyingKit();
  k.signOn(MID);
  const id = k.fly(ACROSS);
  assert.ok(k.run(30 * MINUTE, () => k.acts.length === 4));
  assert.deepStrictEqual(texts(k).filter(x => !HOLD.test(x)), [`HO ${MID}`, 'withdraw', `HO ${MID}`]);
  assert.match(texts(k)[2], HOLD);
  k.run(5 * MINUTE);
  assert.equal(k.acts.length, 4, 'then it waits');
  assert.equal(facts(k, id).lateral.state, 'HOLDING');
  assert.equal(k.answer(MID, k.offer(id).id, 'grant').ok, true);
  k.run(3);
  const [via, contact] = texts(k).slice(4);
  assert.match(via, new RegExp(`^VIA (WESTB )?MIDAA MIDBB EASTA OUTER CW ${MID}$`));
  assert.equal(contact, `FC ${MID}`);
  assert.equal(k.acts.length, 6, 'the check-in is the human\'s');
  assert.equal(k.type(MID, id, 'CI').ok, true);
  assert.equal(holder(k, id), MID);
  clean(k);
});

test('UNABLE: hold, and no new offer until 5 minutes before the EFC', () => {
  const k = flyingKit();
  k.signOn(MID);
  const id = k.fly(ACROSS);
  assert.ok(k.run(20 * MINUTE, () => k.acts.length === 1));
  assert.equal(k.answer(MID, k.offer(id).id, 'unable').ok, true);
  assert.ok(k.run(10 * MINUTE, () => k.acts.length === 2));
  assert.match(texts(k)[1], HOLD);
  const { efc } = facts(k, id).lateral.values.hold;
  assert.ok(k.run(20 * MINUTE, () => k.acts.length === 3));
  assert.match(texts(k)[2], HOLD, 'the hold given again first');
  assert.ok(Math.abs(efc - k.t.now - 5 * MINUTE * 1000) <= 2000, 'five minutes before the EFC');
  assert.equal(facts(k, id).lateral.values.hold.efc, efc + 15 * MINUTE * 1000);
  assert.ok(k.run(10 * MINUTE, () => k.acts.length === 4));
  assert.equal(texts(k)[3], `HO ${MID}`);
  clean(k);
});

test('accepted with restrictions: contact', () => {
  const k = flyingKit();
  k.signOn(MID);
  const id = k.fly(ACROSS);
  assert.ok(k.run(20 * MINUTE, () => k.offer(id)));
  assert.equal(k.answer(MID, k.offer(id).id, 'grantWithRestrictions', { restrictions: 'cross the boundary at FL330' }).ok, true);
  k.run(5);
  assert.deepStrictEqual(texts(k), [`HO ${MID}`, `FC ${MID}`]);
  clean(k);
});

test('never a path change while an offer is open', () => {
  const k = flyingKit();
  k.signOn(MID);
  const id = k.fly(ACROSS);
  const PATH = /^(H|VIA) /;
  let open = false;
  let changed = 0;
  // an hour of a human who never answers: offers, withdrawals and holds in turn
  k.run(60 * MINUTE, () => {
    for (const what of texts(k).splice(changed)) {
      if (PATH.test(what)) assert.equal(open, false, `${what} under an open offer`);
      changed += 1;
    }
    open = Boolean(k.offer(id));
    return false;
  });
  assert.ok(texts(k).filter(x => PATH.test(x)).length >= 4);
  assert.equal(facts(k, id).control.values.holder, WEST);
  clean(k);
});

test('a human signs on after each single act: no further act, and every act a human could type is still taken', () => {
  for (let n = 1; n <= 6; n++) {
    const k = flyingKit();
    const answers = n > 3;               // the longer way: a human at the next Center who answers late
    if (answers) k.signOn(MID);
    const id = k.fly(ACROSS);
    const late = () => {
      if (answers && k.acts.length === 4 && k.offer(id)) k.answer(MID, k.offer(id).id, 'grant');
      return k.acts.length >= n;
    };
    assert.ok(k.run(40 * MINUTE, late), `${n} acts`);
    k.signOn(WEST, MID, EAST, NORTH);
    const done = k.acts.length;
    k.run(30);
    assert.equal(k.acts.length, done, `after ${texts(k).join(', ')}`);

    const by = holder(k, id);
    const open = k.offer(id);
    if (open) assert.equal(k.answer(by, open.id, 'withdraw').ok, true);
    const agreed = facts(k, id).control.values.receiving?.position;
    const cw = agreed ? ` CW ${agreed}` : '';
    for (const text of ['H090', '330', 'VIA MIDAA EASTA']) {
      const out = k.type(by, id, `${text}${cw}`);
      assert.equal(out.ok, true, `${text}${cw} after ${done} acts: ${JSON.stringify(out.refusal)}`);
    }
    clean(k);
  }
});

test('a human signs off with a flight on a heading at FL310: VIA the rest of its route, still FL310', () => {
  const k = flyingKit();
  k.signOn(WEST);
  const id = k.fly({ ...ACROSS, at: { lat: 35, lon: 27.98 } });
  k.run(2);
  assert.equal(k.type(WEST, id, 'L060 310').ok, true);
  k.run(2 * MINUTE);
  assert.deepStrictEqual(k.acts, []);
  k.signOff(WEST);
  k.run(2);
  assert.deepStrictEqual(k.acts[0], [WEST, 'VIA WESTB MIDAA MIDBB EASTA OUTER']);
  assert.equal(facts(k, id).lateral.state, 'ROUTE');
  assert.equal(facts(k, id).vertical.values.alt, 310);
  assert.ok(k.run(20 * MINUTE, () => holder(k, id) === MID));
  assert.equal(facts(k, id).vertical.values.alt, 310);
  clean(k);
});

test('an offer goes to the next Center on the route, not to one the nose points at in a turn', () => {
  const k = flyingKit();
  const id = k.fly({ pos: WEST, route: ['WTURN', 'MIDAA', 'EASTA'], at: { lat: 35.8, lon: 28.9 }, hdg: 0 });
  let north = false;
  assert.ok(k.run(30 * MINUTE, () => {
    north ||= k.flight.lookupsFor(k.flight.store.world()).routes(WEST, id, null).some(r => r.to === NORTH);
    return holder(k, id) === MID;
  }));
  assert.equal(north, true, 'the strips would have offered it to the north');
  assert.deepStrictEqual(k.acts, handoff(WEST, MID));
});

test('a player\'s flight offered to an automatic Center: no act', () => {
  const k = flyingKit();
  k.signOn(WEST);
  const id = k.fly({ ...ACROSS, route: ROUTE.slice(1), at: { lat: 35, lon: 29 }, player: true });
  k.run(3);
  assert.equal(k.type(WEST, id, `HO ${MID}`).ok, true);
  k.run(2 * MINUTE);
  assert.deepStrictEqual(k.acts, []);
  assert.equal(k.offer(id).state, 'OPEN');
});

test('a refused act is logged once per flight and code, and tried again', () => {
  const k = flyingKit();
  k.fly({ ...ACROSS, route: ROUTE.slice(1), at: { lat: 35, lon: 29 } });
  k.over.refuse = 'NO_ROUTE';
  k.run(10);
  assert.ok(k.over.tries >= 8, `${k.over.tries} tries`);
  assert.deepStrictEqual(k.refusals(), ['NO_ROUTE']);
  k.over.refuse = null;
  k.run(1);
  assert.equal(k.acts.length, 1);
});

test('an automatic role without duties stops start-up', () => {
  assert.throws(() => createAutomation({ duties: {} }), /automatic and has no duties/);
});

// Sectors of one Facility (docs/superpowers/specs/2026-12-23-ankara-sectors-design.md §5).
const [SEC_A, SEC_B, SEC_C] = ['SEC_A', 'SEC_B', 'SEC_C'];
const OVER_SECTORS = Object.freeze({ pos: SEC_A, route: ['SECAA', 'SECBB', 'SECCC'], at: { lat: 27, lon: 28.5 } });

test('sector to sector inside a Facility, as between Centers, and never back', () => {
  const k = flyingKit({ sectors: true });
  const id = k.fly(OVER_SECTORS);
  k.run(80 * MINUTE, () => k.acOf(id).lon > 37);
  assert.deepStrictEqual(k.acts, [...handoff(SEC_A, SEC_B), ...handoff(SEC_B, SEC_C)]);
  clean(k);
});

test('a human works two of the sectors: offered to the first of them, moved on inside, handed by them to nobody else', () => {
  const k = flyingKit({ sectors: true });
  k.work('ann', SEC_B, SEC_C);
  const id = k.fly(OVER_SECTORS);
  assert.ok(k.run(20 * MINUTE, () => k.offer(id)?.to === SEC_B));
  assert.equal(k.answer(SEC_B, k.offer(id).id, 'grant').ok, true);
  k.run(2);
  assert.equal(k.type(SEC_B, id, 'CI').ok, true);
  assert.ok(k.run(60 * MINUTE, () => holder(k, id) === SEC_C));
  assert.deepStrictEqual(k.acts.map(([pos]) => pos), [SEC_A, SEC_A]);
  assert.equal(facts(k, id).frequency.values.position, SEC_B, 'the pilot stays on the frequency');
  clean(k);
});
