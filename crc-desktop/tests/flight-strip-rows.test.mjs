/* Which strips stand where (STATE-MODEL-PLAN-S3 Task 7): bay, the bay's sections in the facility file's order, groups,
   and the order inside. The server says the section, the group and the sort key; the Facility its own order. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { stripRows } from '../app/public/js/panels/flight/strip-rows.js';

const SECTIONS = { LC: ['outbound', 'inbound'], AP: ['inbound', 'outbound', 'transit'] };
/** `at`: { [id]: { [hat]: [section, group, sortKey] } }, `order`: { [hat]: { [id]: n } } */
const own = (hat) => ({ key: hat, name: hat, hats: [hat], sections: SECTIONS[hat] });
function rows({ hats = ['LC'], bays = hats.map(own), at, order = {}, held = null }) {
  return stripRows({ bays, held, store: {
    hatOf: (id, of) => of.find(h => at[id][h]) ?? null,
    records: Object.keys(at).map(id => ({ id })),
    sectionAt: (id, hat) => { const s = at[id][hat]; return s ? { section: s[0], group: s[1], sortKey: s[2], dimmed: false } : null; },
    orderAt: (id, hat) => order[hat]?.[id] ?? null,
  } });
}
const brief = (rs) => rs.map(r => `${r.name} ${r.section}${r.group ? ` ${r.group}` : ''}: ${r.strips.map(s => s.id).join(' ')}`.trim());

test('sections in the hat\'s own order, an empty one too, each by its sort key', () => {
  const at = { f1: { LC: ['outbound', null, '02:000000001'] }, f2: { LC: ['outbound', null, '00:000000002'] }, f3: { LC: ['inbound', null, '01:000000003'] } };
  assert.deepEqual(brief(rows({ at })), ['LC outbound: f2 f1', 'LC inbound: f3']);
  assert.deepEqual(brief(rows({ at: {} })), ['LC outbound:', 'LC inbound:']);
  assert.deepEqual(rows({ at })[0].strips[0], { id: 'f2', hat: 'LC', hats: ['LC'], key: 'f2@LC' });
});

test('the Facility\'s own order goes first, the rest behind it by sort key', () => {
  const at = { f1: { LC: ['outbound', null, '00:1'] }, f2: { LC: ['outbound', null, '01:2'] }, f3: { LC: ['outbound', null, '02:3'] }, f4: { LC: ['outbound', null, '03:4'] } };
  assert.deepEqual(brief(rows({ at, order: { LC: { f4: 0, f2: 1 } } }))[0], 'LC outbound: f4 f2 f1 f3');
});

test('a section is split only when its strips are of more than one group', () => {
  const one = { f1: { LC: ['outbound', 'LTAG/05', '0'] }, f2: { LC: ['outbound', 'LTAG/05', '1'] } };
  assert.deepEqual(brief(rows({ at: one }))[0], 'LC outbound: f1 f2');
  const two = { ...one, f3: { LC: ['outbound', 'LTAG/23', '0'] }, f4: { LC: ['outbound', null, '0'] } };
  assert.deepEqual(brief(rows({ at: two })), ['LC outbound LTAG/05: f1 f2', 'LC outbound LTAG/23: f3', 'LC outbound: f4', 'LC inbound:']);
});

test('a flight two hats list is in both (H280)', () => {
  const at = { f1: { LC: ['outbound', null, '0'], AP: ['outbound', null, '0'] } };
  assert.deepEqual(brief(rows({ hats: ['AP', 'LC'], at })), ['AP inbound:', 'AP outbound: f1', 'AP transit:', 'LC outbound: f1', 'LC inbound:']);
});

test('a bay of several hats has its sections once, and a flight two of them list once, as the hat the store names', () => {
  const bay = { key: 'A/CTR', name: 'A', hats: ['X', 'Y'], sections: ['inbound', 'transit'] };
  const at = { f1: { X: ['transit', null, '0'], Y: ['transit', null, '0'] }, f2: { Y: ['inbound', null, '1'] }, f3: { LC: ['inbound', null, '0'] } };
  const got = rows({ bays: [bay], at });
  assert.deepEqual(brief(got), ['A inbound: f2', 'A transit: f1']);
  assert.deepEqual(got[1].strips, [{ id: 'f1', hat: 'X', hats: ['X', 'Y'], key: 'f1@A/CTR' }]);
});

test('while the pointer is over the list the order stands still; a new strip goes to the end', () => {
  const at = { f1: { LC: ['outbound', null, '05'] }, f2: { LC: ['outbound', null, '01'] }, f3: { LC: ['outbound', null, '00'] } };
  assert.deepEqual(brief(rows({ at, held: ['f1@LC', 'f2@LC'] }))[0], 'LC outbound: f1 f2 f3');
  assert.deepEqual(brief(rows({ at, order: { LC: { f2: 0 } }, held: ['f1@LC', 'f2@LC', 'f3@LC'] }))[0], 'LC outbound: f1 f2 f3');
});
