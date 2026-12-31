// What people on deck do while nobody needs them (src/flight/ship/deck/crew/{pastimes,lee,leaving}.js, docs/adr/0239): small jobs of the lowest lane, at a place beside something, and a tug is parked where it was needed last.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url), from = (name) => require(`../src/flight/ship/deck/${name}.js`);
const { deckInputs } = require('../src/flight/ship/deck-due.js'), { NIMITZ } = from('plans/index'), G = from('geometry'), { isInCatapultArea } = from('catapult-area'), { awayFrom } = from('crew-near'), M = from('movers');
const { left } = from('crew/leaving'), { KINDS } = from('crew/kinds'), { tick, newCrew } = from('crew/jobs');

const IDLE = Object.keys(KINDS).filter(id => KINDS[id].lane === 'IDLE');
function deck() {
  const k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 12), teams: { tugs: 5 } })] });
  const second = () => { k.at(k.now() + 1000); for (let m = 0; m < 60; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; assert.equal(k.apply(due).refusal, undefined, JSON.stringify(due).slice(0, 200)); } };
  return { k, second, crew: () => k.fact(SHIP, 'deckTeams').values, jets: () => Object.values(k.fact(SHIP, 'deckJets').values.jets).filter(j => j.state === 'STANDING').map(j => ({ ...j.at, type: j.type })) };
}
/** Where each is now, and whether he stands. */
const seenAt = (all, now) => Object.entries(all).map(([id, m]) => { const x = { role: m.jacket ? 'HANDLER' : 'TUG', ...m }; return { id, job: m.job, at: M.placeOf(x, now), isMoving: M.isMoving(x, now) }; });

test('with nothing to do they always have a pastime, of many kinds, and stand beside something: never in the open, in the landing area or before a catapult', () => {
  const { k, second, crew, jets } = deck(), kinds = new Set(), places = {};
  let stands = 0, inOpen = 0, idle = 0, seen = 0;
  for (let s = 0; s < 420; s += 1) {
    second();
    if (s < 90 || s % 10) continue;
    const { people, tools, jobs } = crew(), all = jets(), tugs = seenAt(Object.fromEntries(Object.entries(tools).filter(([, t]) => t.what === 'TRACTOR')), k.now());
    for (const { id, ...m } of seenAt(people, k.now())) {
      seen += 1;
      if (!m.job) { idle += 1; continue; }
      kinds.add(jobs[m.job].kind);
      if (m.isMoving) continue;
      stands += 1; (places[id] ??= new Set()).add(`${Math.round(m.at.f / 2)}/${Math.round(m.at.r / 2)}`);
      assert.ok(!G.isInLandingArea(NIMITZ, m.at), `${id} in the landing area`);
      assert.ok(!Object.keys(NIMITZ.catapults).some(no => isInCatapultArea(NIMITZ, { ...m.at, h: 0 }, no, 'FA18')), `${id} before a catapult`);
      const m2 = Math.min(G.toEdge(NIMITZ.island, m.at), G.toEdge(NIMITZ.hull, m.at), ...tugs.map(t => G.gap(t.at, m.at) - 1.5), ...NIMITZ.teams.carts.map(([f, r]) => G.gap({ f, r }, m.at)), ...all.map(j => awayFrom(j, m.at)));
      if (m2 > 4.1) inOpen += 1;
    }
  }
  assert.ok(IDLE.filter(k => kinds.has(k)).length >= 6, [...kinds].join());
  assert.ok(inOpen / stands < 0.02, `${inOpen} of ${stands} in the open`);
  assert.ok(idle / seen < 0.12, `${idle} of ${seen} with nothing at all`);
  const moved = Object.values(places).filter(p => p.size > 1).length;
  assert.ok(moved > 40, `${moved} people were at more than one place`);
});

test('no place is made for tugs: each is parked beside something, not before a nose, and they are spread', () => {
  const { k, second, crew, jets } = deck();
  for (let s = 0; s < 150; s += 1) second();
  const tugs = seenAt(Object.fromEntries(Object.entries(crew().tools).filter(([, t]) => t.what === 'TRACTOR')), k.now()).map(t => t.at);
  for (const [i, t] of tugs.entries()) {
    assert.ok(G.toEdge(NIMITZ.island, t) <= 4.6 || jets().some(j => awayFrom(j, t) <= 4.6), JSON.stringify(t));
    assert.ok(tugs.every((o, n) => n === i || G.gap(o, t) > 4), JSON.stringify(tugs));
  }
});

test('whoever is in a pastime counts as free; the other two go on talking, and one alone has finished', () => {
  const person = (job, post) => ({ jacket: 'GREEN', cat: null, job, post, idleSince: 0 }), talk = { kind: 'TALK', about: 'x', state: 'WORKING', since: 0, posts: { mate1: 'A', mate2: 'B', mate3: 'C' }, tools: {}, at: null, isEnding: null };
  const crew = { people: { A: person('TALK A', 'mate1'), B: person('TALK A', 'mate2'), C: person('TALK A', 'mate3') }, tools: {}, jobs: { 'TALK A': talk }, tries: {} };
  const two = left(crew, 'A', 5);
  assert.deepEqual([two.people.A.job, two.people.B.job, Object.values(two.jobs['TALK A'].posts)], [null, 'TALK A', ['B', 'C']]);
  const none = left(two, 'B', 6);
  assert.deepEqual([none.people.B.job, none.people.C.job, none.jobs], [null, null, {}]);
});

test('a real job takes somebody out of his pastime at once, and nothing is said of it', () => {
  const crew = newCrew(['A', 'B', 'C', 'D'].map(id => ({ id, jacket: 'GREEN', cat: null })), [], 0);
  const busy = { ...crew, people: Object.fromEntries(Object.entries(crew.people).map(([id, m]) => [id, { ...m, job: `VIEW ${id}`, post: 'mate' }])), jobs: Object.fromEntries(Object.keys(crew.people).map(id => [`VIEW ${id}`, { kind: 'VIEW', about: 'x', state: 'WORKING', since: 0, posts: { mate: id }, tools: {}, at: [{ flow: 'VIEW', step: 'looks', since: 0, next: null }], isEnding: null }])) };
  const board = { needs: () => [{ id: 'CRASH', kind: 'CRASH', about: 'x' }], eta: () => 5, isGone: () => false, isThere: () => false, isActionDone: () => false, isLastStep: () => false, isSafe: () => true, lookAt: () => false, look: () => false, isMet: () => false };
  const out = tick(busy, board, 1000);
  assert.equal(Object.values(out.crew.jobs).filter(j => j.kind === 'CRASH').length, 1);
  assert.equal(Object.values(out.crew.jobs).filter(j => j.kind === 'VIEW').length, 0);
  assert.ok(!out.said.some(s => s.what === 'BROKEN_OFF'), JSON.stringify(out.said));
});
