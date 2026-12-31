// The tow bars of a flight deck and the chocks (src/flight/ship/deck/crew/{bars,chocks,work}.js; CV NATOPS 7.4.3 to 7.4.6): every cold jet has its bar on, and no pilot starts with it.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url), from = (name) => require(`../src/flight/ship/deck/${name}.js`);
const { deckInputs } = require('../src/flight/ship/deck-due.js'), { worked, settled } = from('crew/work'), { firstBars, isWithBar } = from('crew/bars'), { chocksOf } = from('crew/chocks'), { boardOf } = from('crew/board');
const G = from('geometry'), { isInCatapultArea } = from('catapult-area'), { NIMITZ } = from('plans/index');

function deck() {
  const k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 8), teams: { tugs: 7 } })] }), here = [], left = [];
  k.lookups.deckUnits = () => ({ here, left, towed: {}, lost: [] });
  const crew = () => k.fact(SHIP, 'deckTeams').values, jets = () => k.fact(SHIP, 'deckJets').values.jets;
  const second = () => { k.at(k.now() + 1000); for (let m = 0; m < 80; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; const r = k.apply(due); assert.equal(r.refusal, undefined, `${due.kind}: ${r.refusal} ${r.detail}`); } };
  second();
  return { k, here, left, crew, jets, second, barOf: (side) => Object.values(crew().bars).find(b => b.jet === side) ?? null };
}
const until = (s, is, most) => { for (let i = 0; i < most; i += 1) { if (is()) return i; s.second(); } assert.fail('not within the time'); };

test('at the beginning every cold jet has its bar on, below too; those of the others and the standby\'s lie in racks', () => {
  const jets = { 1: { type: 'FA18', state: 'STANDING' }, 2: { type: 'FA18', state: 'HANGAR' }, 3: { type: 'F14', state: 'OUT' } }, bars = Object.values(firstBars({ plan: NIMITZ, jets }, 0));
  assert.deepEqual(bars.map(b => [b.type, b.state, b.jet]), [['FA18', 'CONNECTED', '1'], ['FA18', 'CONNECTED', '2'], ['F14', 'STOWED', null], ['FA18', 'STOWED', null]]);
  for (const b of bars.slice(2)) assert.ok(NIMITZ.teams.racks[b.rack]);
});

test('the racks are at the deck\'s edge, clear of the landing area, the catapults and the elevators', () => {
  for (const [f, r] of NIMITZ.teams.racks) {
    const p = { f, r };
    assert.ok(G.isOnDeck(NIMITZ, p) && G.toEdge(NIMITZ.hull, p) < 2.5, `${f}/${r}`);
    assert.ok(!G.isInLandingArea(NIMITZ, p) && !Object.keys(NIMITZ.catapults).some(no => isInCatapultArea(NIMITZ, p, no, 'FA18')) && !Object.values(NIMITZ.elevators).some(e => G.isInside(e.opening, p)), `${f}/${r}`);
  }
});

test('a pilot gets into a jet: its bar is in a rack before he gets the sign to start; when he has gone it gets one again', () => {
  const s = deck(), first = Object.keys(s.jets()).find(x => s.jets()[x].type === 'FA18' && s.jets()[x].state === 'STANDING'), at = { ...s.jets()[first].at };
  s.k.jet({ unit: 1, type: 'FA-18C_hornet' }); s.here.push({ unit: 1, type: 'FA-18C_hornet', ...at, hasEngines: false });
  s.second();
  const side = Object.keys(s.jets()).find(x => s.jets()[x].unit === 1), step = () => s.crew().jobs[`N${side}`]?.at?.at(-1).step;
  assert.equal(s.barOf(side)?.state, 'CONNECTED');
  until(s, () => { assert.notEqual(step(), 'chocks'); return step() === 'begin'; }, 400);
  assert.equal(s.barOf(side), null);
  assert.ok(Object.values(s.crew().bars).every(b => b.jet !== null || b.state === 'STOWED'), 'none lies about');
  assert.equal(chocksOf(s.crew(), side).state, 'ON');
  const { f, r, h } = s.here.pop(); s.left.push({ unit: 1, at: { f, r, h }, isLanded: true }); s.second(); s.left.length = 0;
  assert.equal(s.jets()[side].state, 'STANDING');
  until(s, () => s.crew().jobs[`PUT${side}`], 10);
  until(s, () => isWithBar(s.crew(), side), 400);
});

test('a tow: its people come first, never a tractor alone; the tractor is on the bar before the chocks are off, the chocks on before it is let go of, and the bar stays on the jet', () => {
  const s = deck(), side = '308', seen = [];
  assert.equal(s.k.type('CV_HANDLER', SHIP, `TOW ${side} -20/5/0`).refusal, undefined);
  until(s, () => {
    const job = s.crew().jobs[`T${side}`], bar = s.barOf(side).state, chocks = chocksOf(s.crew(), side).state;
    for (const t of Object.values(s.crew().tools)) if (t.job === `T${side}`) assert.equal(Object.keys(job.posts).length, 3);
    if (chocks !== 'ON') assert.equal(bar, 'HOOKED');
    if (s.jets()[side].state === 'TOWED') assert.deepEqual([bar, chocks], ['HOOKED', 'OFF']);
    if (seen.at(-1) !== bar) seen.push(bar);
    return seen.length > 1 && !job;
  }, 900);
  assert.deepEqual(seen, ['CONNECTED', 'BEING HOOKED', 'HOOKED', 'BEING UNHOOKED', 'CONNECTED']);
  assert.equal(s.barOf(side).tool, null);
});

/** A tow of 304 at that step, everybody there. */
function towAt(flow, step, bar) {
  const job = { kind: 'T', about: '304', state: 'WORKING', since: 0, posts: { director: 'A', chocks1: 'B', chocks2: 'C' }, tools: { TRACTOR: 'T1' }, at: [{ flow, step, since: 0, isBegun: true }], isEnding: null };
  return { plan: NIMITZ, units: [], jets: { 304: { type: 'FA18', state: 'STANDING', at: { f: 0, r: 0, h: 0 } } }, crew: { people: {}, tools: { T1: { what: 'TRACTOR', job: 'T304' }, T2: { what: 'TRACTOR', job: null } }, jobs: { T304: job }, bars: { B1: { type: 'FA18', since: 0, jet: null, rack: null, tool: null, job: null, ...bar } }, chocks: {} } };
}
const steps = (deck, ...times) => times.reduce((d, now) => { const kept = { ...d, crew: settled(d, now) }; return { ...kept, crew: worked(kept, now, () => true) }; }, deck);
const without = (d) => settled({ ...d, crew: { ...d.crew, jobs: {} } }, 2000);

test('the bar of the standby tractor goes onto a jet that has none, and stays there', () => {
  const on = steps(towAt('T', 'connect', { state: 'ON THE TRACTOR', tool: 'T1' }), 1000, 15_000), done = steps(on, 16_000).crew.bars.B1;
  assert.equal(on.crew.bars.B1.state, 'BEING HOOKED');
  assert.deepEqual([done.state, done.jet, done.tool], ['HOOKED', '304', 'T1']);
  const { B1 } = steps(towAt('SAFE', 'letGo', { state: 'HOOKED', jet: '304', tool: 'T1' }), 1000, 16_000).crew.bars;
  assert.deepEqual([B1.state, B1.jet, B1.tool], ['CONNECTED', '304', null]);
});

test('broken off while somebody works on it, it is again what it was before', () => {
  const half = steps(towAt('T', 'connect', { state: 'CONNECTED', jet: '304' }), 1000), { B1 } = without(half).bars;
  assert.equal(half.crew.bars.B1.state, 'BEING HOOKED');
  assert.deepEqual([B1.state, B1.jet, B1.job], ['CONNECTED', '304', null]);
  const loose = steps(towAt('T', 'chocksOff', { state: 'HOOKED', jet: '304', tool: 'T1' }), 1000);
  assert.equal(chocksOf(loose.crew, '304').state, 'BEING TAKEN OFF');
  assert.equal(chocksOf(without(loose), '304').state, 'ON');
});

test('a jet without a bar gets the tractor that has one, every other jet one without', () => {
  const fits = (bar) => { const d = towAt('T', 'connect', bar); for (const t of Object.values(d.crew.tools)) Object.assign(t, { at: { f: 9, r: 9 }, way: null, since: null }); return ['T1', 'T2'].map(id => Number.isFinite(boardOf(d, { needs: [], now: 0 }).eta(id, { kind: 'T', about: '304' }))); };
  assert.deepEqual(fits({ state: 'ON THE TRACTOR', tool: 'T1' }), [true, false]);
  assert.deepEqual(fits({ state: 'CONNECTED', jet: '304' }), [true, true]);
});

test('one that lands has neither bar nor chocks', () => {
  const d = towAt('T', 'connect', { state: 'CONNECTED', jet: '304' }), jets = { 304: { ...d.jets[304], state: 'OUT', at: null, unit: 5 } };
  const { bars, chocks } = settled({ ...d, crew: { ...d.crew, jobs: {} }, jets, units: [{ unit: 5, isLanded: true, f: 0, r: 0 }] }, 1000);
  assert.deepEqual([bars.B1.state, bars.B1.jet, chocks['304'].state], ['STOWED', null, 'OFF']);
});
