// The jobs of a flight deck (src/flight/ship/deck/crew/jobs.js) with the dumbest possible pilots: they do anything at any time, some of our own steps fail too. Nobody is stuck, nothing stays for ever.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { tick, newCrew } = require('../src/flight/ship/deck/crew/jobs.js');
const { KINDS } = require('../src/flight/ship/deck/crew/kinds.js');

const MIN = 60_000, STEP = 5000;
const PEOPLE = Object.entries({ YELLOW: 14, BROWN: 12, WHITE: 8, GREEN: 16 }).flatMap(([jacket, n]) => Array.from({ length: n }, (_, i) => ({ id: `${jacket}${i}`, jacket, cat: jacket === 'BROWN' ? null : jacket === 'YELLOW' ? (i < 8 ? String(1 + i % 4) : null) : i < 8 ? String(1 + i % 4) : null })));
const TOOLS = [...Array.from({ length: 5 }, (_, i) => ({ id: `T${i}`, what: 'TRACTOR' })), ...Array.from({ length: 4 }, (_, i) => ({ id: `H${i}`, what: 'HOSE' })), ...Array.from({ length: 2 }, (_, i) => ({ id: `C${i}`, what: 'CART' }))];

/** A deck where every order takes a while, or for ever, or fails; and pilots without sense. */
function world(seed, { isWild = true } = {}) {
  let x = seed; const rnd = () => { x = (x * 1103515245 + 12345) % 2147483648; return x / 2147483648; }, one = (list) => list[Math.floor(rnd() * list.length)];
  const w = { now: 0, pilots: {}, tows: {}, fuel: {}, launching: [], isLanding: false, done: new Map(), thereAt: new Map(), ends: false };
  const key = (job, f) => `${job.about} ${job.kind} ${f.flow}.${f.step} ${f.since}`;
  const pilotOf = (job) => w.pilots[job.about];
  w.act = () => { // what the world does by itself
    if (!w.ends && rnd() < 0.05) w.pilots[`J${Math.floor(w.now / 1000)}`] = { state: 'COLD', clearance: 'NONE', stood: w.now };
    for (const [id, p] of Object.entries(w.pilots)) {
      if (rnd() < (isWild ? 0.06 : 0.03)) { p.state = one(['COLD', 'RUNNING', 'ROLLING', 'ROLLING', 'ON CATAPULT', 'AIRBORNE', 'IN THE WIRES', 'GONE']); p.stood = w.now; }
      if (rnd() < 0.05) p.clearance = one(['NONE', 'READY', 'SENT']);
      if (p.state === 'GONE' || (w.ends && rnd() < 0.05)) delete w.pilots[id];
    }
    if (!w.ends) { if (rnd() < 0.05) w.tows[`t${w.now}`] = true; if (rnd() < 0.05) w.fuel[`f${w.now}`] = true; if (rnd() < 0.01) w.launching = one([[], ['1'], ['1', '2'], ['1', '2', '3', '4']]); if (rnd() < 0.01) w.isLanding = !w.isLanding; }
  };
  w.finish = () => Object.assign(w, { ends: true, launching: [], isLanding: false });
  w.over = (id) => { delete w.tows[id]; delete w.fuel[id]; };
  w.board = {
    needs: () => [
      ...w.launching.map(no => ({ id: `S${no}`, kind: 'S', about: no })), ...(w.isLanding ? [{ id: 'R', kind: 'R', about: 'ship' }, { id: 'HOT', kind: 'HOT', about: 'ship' }] : []),
      ...Object.entries(w.pilots).flatMap(([id, p]) => [...(['COLD', 'RUNNING'].includes(p.state) && p.clearance !== 'SENT' ? [{ id: `N${id}`, kind: 'N', about: id }] : []), ...(p.state === 'ROLLING' ? [{ id: `G${id}`, kind: 'G', about: id }] : []), ...(p.state === 'IN THE WIRES' ? [{ id: `V${id}`, kind: 'V', about: id }] : [])]),
      ...Object.keys(w.tows).map(id => ({ id, kind: 'T', about: id })), ...Object.keys(w.fuel).map(id => ({ id, kind: id.endsWith('5000') ? 'L' : 'U', about: id })),
    ],
    isGone: (job) => ['N', 'G', 'V'].includes(job.kind) && !pilotOf(job),
    areThere: (job) => { const k = `${job.about}${job.kind}${job.since}`; if (!w.thereAt.has(k)) w.thereAt.set(k, rnd() < 0.02 ? Infinity : w.now + 5000 + rnd() * MIN); return w.now >= w.thereAt.get(k); },
    eta: () => rnd() * MIN,
    look: ({ of, is }, job) => { const p = pilotOf(job); if (rnd() < 0.0005) throw new Error('nobody thought of this'); return of === 'A' ? p?.state === is || is.startsWith('speed') : of === 'Z' ? (is.startsWith('still coming') ? p?.clearance === 'SENT' : p?.clearance === is) : of === 'Y' ? (is === 'LAUNCHING' ? w.launching.includes(job.about) : rnd() < 0.05) : of === 'D' ? !w.isLanding : rnd() < 0.7; },
    isDone: (s, job, f) => { const k = key(job, f); if (!w.done.has(k)) w.done.set(k, rnd() < 0.01 ? Infinity : w.now + 5000 + rnd() * 40_000); return w.now >= w.done.get(k); },
    standsMs: (job) => w.now - (pilotOf(job)?.stood ?? w.now),
  };
  return w;
}

function holds(crew, now, label) {
  for (const [id, m] of [...Object.entries(crew.people), ...Object.entries(crew.tools)]) assert.ok(m.job === null || crew.jobs[m.job], `${label}: ${id} is in a job that is over`);
  for (const [id, job] of Object.entries(crew.jobs)) {
    const ids = [...Object.values(job.posts), ...Object.values(job.tools)], k = KINDS[job.kind], isShort = k.later && job.state === 'GATHERING' && !Object.keys(job.tools).length;
    assert.ok(k.posts.every(p => job.posts[p.id]) && (isShort || ids.length >= k.posts.length + k.tools.length), `${label}: ${id} has not all of its people`);
    assert.ok(ids.every(x => (crew.people[x] ?? crew.tools[x]).job === id), `${label}: one of ${id} is elsewhere`);
    if (k.mostMs !== null && !isShort) assert.ok(now - job.since <= k.mostMs + 5 * MIN, `${label}: ${id} goes on for ever`);
  }
}

function day(seed, hours) {
  const w = world(seed), count = { DONE: 0, BROKEN_OFF: 0, ERROR: 0, pilots: 0 }; let crew = newCrew(PEOPLE, TOOLS);
  for (; ; w.now += STEP) {
    if (w.now === hours * 60 * MIN) w.finish();
    w.act();
    const out = tick(crew, w.board, w.now); crew = out.crew;
    for (const s of out.said) { count[s.what] += 1; if (s.why === 'ERROR') count.ERROR += 1; if (s.what === 'DONE') w.over(s.job); }
    holds(crew, w.now, `seed ${seed}, ${w.now / MIN} min`);
    if (w.now % (30 * MIN) === 0) assert.deepEqual(structuredClone(crew), crew);
    if (w.ends && !Object.keys(crew.jobs).length && !Object.keys(w.tows).length && !Object.keys(w.fuel).length && !Object.keys(w.pilots).length) break;
    assert.ok(w.now < (hours + 6) * 60 * MIN, `seed ${seed}: never empty again: ${JSON.stringify(Object.entries(crew.jobs).map(([id, j]) => [id, j.kind, j.state, j.at?.at(-1)]))} ${Object.keys(w.tows).length} tows, ${Object.keys(w.fuel).length} fuel`);
  }
  assert.ok(Object.values(crew.people).every(m => m.job === null) && Object.values(crew.tools).every(t => t.job === null), 'all are free at the end');
  return count;
}

test('20 days with pilots without sense: every job ends, everybody is free again, one failing job never stops another', (t) => {
  const all = Array.from({ length: 20 }, (_, i) => day(i + 1, 4)), sum = (k) => all.reduce((n, c) => n + c[k], 0);
  t.diagnostic(`${sum('DONE')} jobs done, ${sum('BROKEN_OFF')} broken off, ${sum('ERROR')} of them by a failure`);
  assert.ok(sum('DONE') > 2000 && sum('ERROR') > 10);
});

test('a job whose pilot leaves is over at once, a hose is put away first, standby goes to what is urgent', () => {
  const board = (more) => ({ needs: () => [], isGone: () => false, areThere: () => true, eta: () => 0, look: () => false, isDone: () => false, standsMs: () => 0, ...more });
  let out = tick(newCrew(PEOPLE, TOOLS), board({ needs: () => [{ id: 'n', kind: 'N', about: 'J' }, { id: 'u', kind: 'U', about: '304' }] }), 0);
  assert.deepEqual(Object.keys(out.crew.jobs), ['n', 'u']);
  out = tick(out.crew, board(), 1000);
  assert.equal(out.crew.jobs.n, undefined, 'not wanted before it began');
  out = tick(newCrew(PEOPLE, TOOLS), board({ needs: () => [{ id: 'u', kind: 'U', about: '304' }] }), 0);
  const fuelled = board({ needs: () => [{ id: 'u', kind: 'U', about: '304' }] });
  out = tick(out.crew, fuelled, 1000);
  assert.equal(out.orders[0].state, 'CARRIED');
  out = tick(out.crew, board({ isGone: () => true }), 2000);
  assert.equal(out.crew.jobs.u.at[0].flow, 'HOSE');
  const few = [{ id: 'a', jacket: 'GREEN' }, { id: 'b', jacket: 'GREEN' }, { id: 'c', jacket: 'BROWN' }], hot = { id: 'hot', kind: 'HOT', about: 'ship' };
  out = tick(newCrew(few, TOOLS), board({ needs: () => [hot] }), 0);
  out = tick(out.crew, board({ needs: () => [hot, { id: 'v', kind: 'V', about: 'J' }] }), 5000);
  assert.deepEqual(Object.keys(out.crew.jobs), ['v']);
  assert.ok(Object.values(out.crew.people).filter(m => m.job === null).length === 1);
});
