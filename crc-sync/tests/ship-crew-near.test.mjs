// The nearest do it, and nobody keeps an elevator waiting (src/flight/ship/deck/crew/{match,schedule,walk}.js, lifts.js; human, 2026-12-30).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url), from = (name) => require(`../src/flight/ship/deck/${name}.js`);
const { match } = from('crew/match'), { schedule } = from('crew/schedule'), { walkChange } = from('crew/walk'), { viewOf } = from('crew/state');
const USE = Object.freeze({ launching: [], isLandingAreaClosed: true, isLandingAreaReady: false });
const { deckInputs } = require('../src/flight/ship/deck-due.js'), R = from('room'), L = from('lifts'), G = from('geometry'), M = from('movers'), { NIMITZ } = from('plans/index');

test('the team whose last man is there first, not the first post with its nearest: he who stands beside the jet stays there', () => {
  const eta = { A: { bar: 10, chocks: 11 }, B: { bar: 12, chocks: 90 } }, posts = ['bar', 'chocks'].map(id => ({ id, jackets: ['GREEN'] })), free = ['A', 'B'].map(id => ({ id, jacket: 'GREEN' }));
  assert.deepEqual(match(posts, free, (m, p) => eta[m.id][p.id]), { bar: 'B', chocks: 'A' });
  assert.equal(match(posts, free.slice(1), () => 1), null, 'a whole team or nobody');
});

test('against every team there is: none is there sooner, and of those as quick none walks less', () => {
  let seed = 7;
  const r = () => (seed = (seed * 16807) % 2147483647) / 2147483647, COLOURS = ['YELLOW', 'GREEN', 'BROWN'];
  for (let k = 0; k < 400; k += 1) {
    const posts = Array.from({ length: 1 + Math.floor(r() * 3) }, (_, i) => ({ id: `p${i}`, jackets: COLOURS.filter(() => r() < 0.6) })), free = Array.from({ length: 1 + Math.floor(r() * 6) }, (_, i) => ({ id: `m${i}`, jacket: COLOURS[Math.floor(r() * 3)] }));
    const far = Object.fromEntries(free.map(m => [m.id, Object.fromEntries(posts.map(p => [p.id, Math.round(r() * 1e4) * 10]))])), eta = (m, p) => far[m.id][p.id], weigh = (has) => { const all = posts.map(p => { const m = free.find(x => x.id === has[p.id]); return eta(m, p) + p.jackets.indexOf(m.jacket); }); return [Math.max(...all), all.reduce((a, b) => a + b, 0)]; };
    let best = null;
    const go = (i, has) => { if (i === posts.length) { const w = weigh(has); if (!best || w[0] < best[0] || (w[0] === best[0] && w[1] < best[1])) best = w; return; } for (const m of free) if (posts[i].jackets.includes(m.jacket) && !Object.values(has).includes(m.id)) go(i + 1, { ...has, [posts[i].id]: m.id }); };
    go(0, {});
    const has = match(posts, free, eta);
    assert.deepEqual(has && weigh(has), best);
  }
});

test('of tows as urgent as each other the one a free tractor is nearest to goes first; one that waits much longer still goes before it', () => {
  const people = [...Array(4)].map((_, i) => ({ id: `Y${i}`, jacket: 'YELLOW', until: null })).concat([...Array(8)].map((_, i) => ({ id: `B${i}`, jacket: 'BROWN', until: null }))), tools = ['T1', 'T2'].map(id => ({ id, what: 'TRACTOR', until: null }));
  const need = (about, openedAt) => ({ id: `T${about}`, kind: 'T', about, openedAt, dueAt: null }), eta = (_, n) => (n.about === '900' ? 5000 : 60_000);
  assert.equal(schedule({ people, tools, needs: [need('100', 0), need('900', 30_000)] }, eta, 40_000).begin[0].need, 'T900');
  assert.equal(schedule({ people, tools, needs: [need('100', 0), need('900', 600_000)] }, eta, 600_000).begin[0].need, 'T100');
});

/** Elevator 1 with two jets that go below, and its director a step inside its edge (seen in the simulator: everybody waited minutes for him). */
function scene(isBelow = true) {
  const k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 8), teams: { tugs: 5 } })] });
  for (let i = 0; i < 2; i += 1) { k.at(k.now() + 1000); for (let m = 0; m < 60; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; k.apply(due); } }
  const deck = R.deckOf(k.world(), SHIP, k.lookups), sides = Object.keys(deck.jets), jets = Object.fromEntries(sides.slice(0, 2).map((s, i) => [s, { ...deck.jets[s], type: 'FA18', at: L.placeOf(deck, NIMITZ.elevators[1].places[i]), state: 'STANDING', to: null, queue: null, isBelow }]));
  return { deck: { ...deck, jets }, who: Object.keys(deck.crew.people)[0] };
}
/** Him there, and where he is so many seconds later. */
function after(deck, who, p, seconds) {
  let crew = { ...deck.crew, people: { ...deck.crew.people, [who]: { ...deck.crew.people[who], way: [p, p], since: 0 } } }, now = 1000;
  const view = () => ({ ...deck, crew, teams: viewOf(crew, deck.jets) });
  for (; now < seconds * 1000; now += 1000) for (let i = 0; i < 20; i += 1) { const c = walkChange(view(), USE, now); if (!c) break; crew = { ...crew, people: { ...crew.people, ...c.people }, tools: { ...crew.tools, ...c.tools } }; }
  return M.placeOf({ role: 'HANDLER', ...crew.people[who] }, now);
}

test('whoever stands on an elevator that is to go down leaves it within seconds; with nobody going below he may stand there', () => {
  const { deck, who } = scene(), at = { f: 17.25, r: 35 }, { opening } = NIMITZ.elevators[1];
  assert.deepEqual(L.boarded(deck), ['1']);
  assert.ok(G.isInside(opening, at));
  assert.ok(!G.isInside(opening, after(deck, who, at, 12)), 'off it after 12 s');
  assert.deepEqual(L.boarded(scene(false).deck), []);
});
