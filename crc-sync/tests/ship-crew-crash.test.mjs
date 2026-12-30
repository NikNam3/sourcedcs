// Who comes to a jet that has crashed on deck, and who walks at the wing tips where it is narrow (src/flight/ship/deck/crew/needs.js, docs/adr/0239).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { shipKit, deckFile, SHIP, WING } from './helpers/ship-kit.mjs';

const require = createRequire(import.meta.url);
const { deckInputs } = require('../src/flight/ship/deck-due.js'), { createDeckUnits } = require('../src/flight-runtime/ships/deck/units.js');
const { needsOf } = require('../src/flight/ship/deck/crew/needs.js'), { deckOf } = require('../src/flight/ship/deck/room.js');

function deck() {
  const units = new Map(), k = shipKit({ files: [deckFile({ airWing: WING.slice(0, 8), teams: { tugs: 5 } })] });
  k.lookups.deckUnits = () => ({ here: [...units.values()], left: [], towed: {}, lost: [] });
  const second = () => { k.at(k.now() + 1000); for (let m = 0; m < 60; m += 1) { const [due] = deckInputs(k.world(), SHIP, k.lookups, k.now()); if (!due) break; assert.equal(k.apply(due).refusal, undefined); } };
  second();
  return { k, second, units, jobs: () => Object.values(k.fact(SHIP, 'deckTeams').values.jobs), people: () => k.fact(SHIP, 'deckTeams').values.people };
}

test('the crash crew comes to a crashed jet, stands off, and goes when DCS has taken it away', () => {
  const { k, second, units, jobs, people } = deck(), at = { f: 20, r: 0, h: 0 };
  units.set(7, { unit: 7, type: 'FA-18C_hornet', ...at, isLanded: true });
  k.jet({ unit: 7, type: 'FA-18C_hornet' });
  for (let i = 0; i < 5; i += 1) second();
  assert.ok(!jobs().some(j => j.kind === 'CRASH'));
  units.set(7, { ...units.get(7), isCrashed: true });
  for (let i = 0; i < 150; i += 1) second();
  const job = jobs().find(j => j.kind === 'CRASH');
  assert.equal(Object.keys(job.posts).length, 4);
  for (const id of Object.values(job.posts)) { const { at: p, way } = people()[id], q = way ? way.at(-1) : p, m = Math.hypot(q.f - at.f, q.r - at.r); assert.ok(m > 14 && m < 32, `${id} ${m}`); }
  assert.ok(!jobs().some(j => ['N', 'G', 'V'].includes(j.kind)), 'nobody leads it');
  units.delete(7);
  for (let i = 0; i < 5; i += 1) second();
  assert.ok(!jobs().some(j => j.kind === 'CRASH'));
});

test('two walk at the wing tips where a towed jet comes close to another one, not where there is room', () => {
  const { k } = deck(), d = deckOf(k.world(), SHIP, k.lookups), [a, b] = Object.keys(d.jets).filter(s => d.jets[s].state === 'STANDING');
  const by = (gapM) => needsOf({ ...d, jets: { [a]: { ...d.jets[a], at: { f: 0, r: 0, h: 0 } }, [b]: { ...d.jets[b], state: 'TOWED', to: { f: 0, r: gapM, h: 0 } } } }, { use: { launching: [], isLandingAreaClosed: true }, going: [], windows: [], next: null, now: 0 }).filter(n => n.kind === 'WATCH').map(n => n.about);
  assert.deepEqual(by(30), []);
  const close = [8, 9, 10, 11, 12, 13, 14, 15].filter(m => by(m).length);
  assert.ok(close.length > 0, 'somewhere it is narrow');
});

test('DCS says it crashed: marked as long as it is shown', () => {
  let missing = false; const jets = [{ unit: 7, type: 'x', place: { aheadM: 1, rightM: 2 }, h: 0, phase: 'DECK' }, { unit: 8, type: 'x', place: { aheadM: 9, rightM: 2 }, h: 0, phase: 'DECK' }];
  const u = createDeckUnits({ ships: { jetsOf: () => jets, isMissing: () => missing }, store: { world: () => ({ places: {} }) }, directory: { shipIds: () => [SHIP] }, towedOf: () => ({}), lostOf: () => [] });
  u.crashed(7);
  assert.deepEqual(u.deckUnitsOf(SHIP).here.map(x => x.isCrashed), [true, undefined]);
  missing = true; u.note(); missing = false;
  assert.deepEqual(u.deckUnitsOf(SHIP).here.map(x => x.isCrashed), [undefined, undefined]);
});
