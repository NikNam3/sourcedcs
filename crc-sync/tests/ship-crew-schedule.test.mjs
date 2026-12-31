// The deck chief (src/flight/ship/deck/crew/schedule.js): order, whole teams, nobody starves, also over many random days.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { schedule, againAfter } = require('../src/flight/ship/deck/crew/schedule.js');
const { KINDS } = require('../src/flight/ship/deck/crew/kinds.js');

const MIN = 60_000, near = () => 0;
const crew = (counts) => Object.entries(counts).flatMap(([jacket, n]) => Array.from({ length: n }, (_, i) => ({ id: `${jacket[0]}${i}`, jacket, until: null, isStandby: false, lane: null })));
const things = (counts) => Object.entries(counts).flatMap(([what, n]) => Array.from({ length: n }, (_, i) => ({ id: `${what}${i}`, what, until: null, isStandby: false })));
const need = (id, kind, more = {}) => ({ id, kind, openedAt: 0, dueAt: null, notBefore: 0, isFirst: false, frees: [], ...more });
const FULL = { YELLOW: 14, BROWN: 12, WHITE: 8, GREEN: 16 }, THINGS = { TRACTOR: 5, HOSE: 4, CART: 2 };
const begun = (deck, now = 0, eta = near) => schedule(deck, eta, now).begin.map(b => b.need);

test('what is urgent goes first, the rest by the latest time it can begin', () => {
  const people = crew({ YELLOW: 1, GREEN: 3 }), tools = things({ TRACTOR: 2, HOSE: 1 });
  assert.deepEqual(begun({ people, tools, needs: [need('late', 'T', { dueAt: 60 * MIN }), need('soon', 'T', { dueAt: 10 * MIN })] }), ['soon']);
  assert.deepEqual(begun({ people: crew(FULL), tools: things(THINGS), needs: [need('fuel', 'U'), need('guide', 'G'), need('crash', 'CRASH')] }), ['crash', 'guide', 'fuel']);
  assert.deepEqual(begun({ people, tools, needs: [need('soon', 'T', { dueAt: 10 * MIN }), need('asked', 'T', { dueAt: 60 * MIN, isFirst: true })] }), ['asked'], 'HANDLER wants it first');
});

test('what stands in the way is as urgent as what waits for it', () => {
  const deck = { people: crew({ YELLOW: 1, GREEN: 3 }), tools: things({ TRACTOR: 2 }) };
  assert.deepEqual(begun({ ...deck, needs: [need('other', 'T', { dueAt: 20 * MIN }), need('blocker', 'T', { dueAt: 90 * MIN, frees: ['next'] }), need('next', 'T', { dueAt: 15 * MIN })] }), ['blocker']);
});

test('a whole team or nobody; a tow gets its people first, at most three teams wait, and only one that waits gets a tractor', () => {
  assert.deepEqual(begun({ people: crew({ YELLOW: 2, GREEN: 3 }), tools: things({ TRACTOR: 5 }), needs: [need('a', 'T'), need('b', 'T')] }), ['a']);
  const five = ['a', 'b', 'c', 'd', 'e'].map(id => need(id, 'T')), given = (deck, eta = near) => schedule({ people: [], needs: [], ...deck }, eta, 0).give;
  const all = schedule({ people: crew(FULL), tools: things({ TRACTOR: 5 }), needs: five }, near, 0);
  assert.deepEqual(all.begin.map(b => [b.need, b.tools]), [['a', {}], ['b', {}], ['c', {}]]);
  assert.deepEqual(all.give, [], 'no tractor without people');
  assert.deepEqual(begun({ people: crew(FULL), tools: [], needs: five.slice(2), waiting: five.slice(0, 2) }), ['c']);
  assert.deepEqual(given({ tools: things({ TRACTOR: 3 }), waiting: five.slice(0, 3) }).map(g => g.need), ['a', 'b'], 'one tractor stays');
  const standby = things({ TRACTOR: 2 }); Object.assign(standby[0], { until: Infinity, isStandby: true });
  assert.deepEqual(given({ tools: standby, waiting: five.slice(0, 1) }), [{ need: 'a', tools: { TRACTOR: 'TRACTOR1' } }], 'the one on standby is the spare');
  assert.deepEqual(given({ tools: standby.slice(0, 1), waiting: five.slice(0, 1) }), []);
  assert.deepEqual(given({ tools: standby.slice(0, 1), waiting: [{ ...five[0], isNow: true }] }).map(g => g.tools.TRACTOR), ['TRACTOR0'], 'a jet in the wires takes it');
  assert.deepEqual(given({ tools: things({ TRACTOR: 3 }), waiting: five.slice(0, 1) }, () => Infinity), [], 'none fits');
});

test('a tow that waits for its bar makes the bar as urgent as itself', () => {
  assert.deepEqual(begun({ people: crew({ GREEN: 2 }), tools: [], needs: [need('u', 'PUT', { dueAt: 10 * MIN }), need('p', 'PUT', { dueAt: 60 * MIN, frees: ['t'] }), need('t', 'T', { isNow: true, notBefore: Infinity })] }), ['p']);
});

test('the nearest go, and change places where only one of them can do the other post', () => {
  const people = crew({ GREEN: 1, WHITE: 1 }), [green, white] = people;
  const { begin } = schedule({ people, tools: things({ HOSE: 1 }), needs: [need('u', 'U')] }, (m, _, p) => (m === white && p.id === 'port' ? Infinity : m === green ? 1 : 5000), 0);
  assert.deepEqual(begin[0].posts, { hose: white.id, port: green.id });
  assert.deepEqual(begun({ people, tools: things({ HOSE: 1 }), needs: [need('u', 'U')] }, 0, () => Infinity), []);
});

test('a big job keeps those it waits for: a small one gets them only when it is done before', () => {
  const people = crew({ YELLOW: 4, GREEN: 12 }), busy = people.filter(m => m.jacket === 'GREEN').slice(0, 4);
  const at = (until) => { for (const m of busy) Object.assign(m, { until, lane: 'PLANNED' }); return { people, tools: things(THINGS), needs: [need('walk', 'FOD', { dueAt: 8 * MIN, isFirst: true }), need('fuel', 'U', { dueAt: 40 * MIN })] }; };
  assert.deepEqual(begun(at(2 * MIN)), []);
  assert.deepEqual(begun(at(10 * MIN)), ['fuel']);
});

test('those on standby go to what is urgent, not to planned work', () => {
  const people = crew({ GREEN: 3 }).map(m => ({ ...m, until: Infinity, isStandby: true, lane: 'NOW' }));
  assert.deepEqual(begun({ people, tools: things({ HOSE: 1 }), needs: [need('u', 'U')] }), []);
  assert.deepEqual(begun({ people: [...people, ...crew({ YELLOW: 1 }), { id: 'x', jacket: 'BROWN', until: null, isStandby: false, lane: null }], tools: [], needs: [need('n', 'N')] }), ['n']);
});

test('tried again later each time, and HANDLER sees it from the third time on', () => {
  assert.deepEqual([1, 2, 3, 9].map(n => { const a = againAfter(n, 0); return [a.notBefore / MIN, a.isForHandler]; }), [[1, false], [2, false], [4, true], [10, true]]);
});

/** One day: needs come at random, jobs take up to half as long again as thought. */
function day(seed, hours) {
  let x = seed; const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; };
  const people = crew(FULL), tools = things(THINGS), all = [...people, ...tools], waiting = new Map(), running = [], over = { waits: [], begun: 0 }, teams = [];
  const KINDS_OFTEN = ['T', 'T', 'T', 'U', 'U', 'L', 'G', 'G', 'N', 'V', 'WATCH', 'ELEV', 'FOD'];
  let now = 0, next = 0, no = 0;
  while (now < hours * 60 * MIN || waiting.size) {
    assert.ok(now < (hours + 3) * 60 * MIN, `seed ${seed}: still waiting ${[...waiting.values()].map(n => n.kind)}`);
    if (now >= next && now < hours * 60 * MIN) { const kind = KINDS_OFTEN[Math.floor(rnd() * KINDS_OFTEN.length)]; waiting.set(++no, need(no, kind, { openedAt: now })); next = now + rnd() * 1.6 * MIN; }
    for (const j of running.filter(j => j.endsAt <= now)) { running.splice(running.indexOf(j), 1); for (const m of j.who) Object.assign(m, { until: null, lane: null }); }
    const { begin, give } = schedule({ needs: [...waiting.values()], people, tools, waiting: teams.map(j => j.need) }, () => 0, now);
    for (const g of give) {
      const j = teams.find(x => x.need.id === g.need), tug = tools.find(t => t.id === g.tools.TRACTOR);
      assert.ok(j && tug.until === null, 'only a team that waits gets a free one');
      teams.splice(teams.indexOf(j), 1); Object.assign(tug, { until: now + KINDS.T.workMs, lane: 'PLANNED' }); running.push({ who: [...j.who, tug], endsAt: now + KINDS.T.workMs * (0.8 + rnd() * 0.7) });
    }
    for (const b of begin) {
      const n = waiting.get(b.need), k = KINDS[n.kind], ids = [...Object.values(b.posts), ...Object.values(b.tools)], who = ids.map(id => all.find(m => m.id === id));
      assert.ok(new Set(ids).size === ids.length && k.posts.every(p => b.posts[p.id]) && ids.length >= k.posts.length + (k.later ? 0 : k.tools.length), 'everybody, each once');
      assert.ok(who.every(m => m.until === null), 'all were free');
      for (const m of who) Object.assign(m, { until: now + k.workMs, lane: k.lane });
      if (k.later) teams.push({ who, need: { ...n, openedAt: now } }); else running.push({ who, endsAt: now + k.workMs * (0.8 + rnd() * 0.7) });
      assert.ok(teams.length <= 3, 'three teams wait at most'); waiting.delete(b.need); over.begun += 1;
      over.waits.push({ kind: n.kind, ms: now - n.openedAt });
    }
    for (const m of all) if (m.until !== null && m.until <= now) m.until = now + 10_000; // it takes longer than thought
    now += 10_000;
  }
  return over;
}

test('200 busy days: every job begins, none waits for ever', (t) => {
  const waits = Array.from({ length: 200 }, (_, i) => day(i + 1, 3)).flatMap(d => d.waits), worst = (lane) => Math.max(...waits.filter(w => KINDS[w.kind].lane === lane).map(w => w.ms)) / MIN;
  t.diagnostic(`${waits.length} jobs, longest wait: urgent ${worst('NOW').toFixed(1)} min, planned ${worst('PLANNED').toFixed(1)} min`);
  assert.ok(waits.length > 20_000);
  assert.ok(worst('NOW') <= 12, `urgent: ${worst('NOW')} min`);
  assert.ok(worst('PLANNED') <= 60, `planned: ${worst('PLANNED')} min`);
});
