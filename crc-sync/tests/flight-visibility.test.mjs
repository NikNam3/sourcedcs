// Who sees a flight (STATE-MODEL-PLAN-S2 Task 5; docs/wip/DES-STATE-MODEL.md §5.1, §6.1, §11; questions.md Q25, Q27).
// A Position is a party when it identified the flight, holds or receives control, the frequency was sent to it or the
// flight is on it, it is the `to` or `from` of an open request (the radar handoff offer is one), a Position party of a
// live relation, or the plan's posting target; an ENDED flight has none. Rows: [name (cite), world setup, Position,
// the parties of f1, does the Position see f1].
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { engineWorld, engineCtx } from './helpers/flight-engine-world.mjs';
import { deepFreeze } from './helpers/flight-kit.mjs';

const require = createRequire(import.meta.url);
const { partiesOf, seesFlight, visibleTo, facilitiesSeeing, dimmedAt } = require('../src/flight/visibility.js');
const { openRequest } = require('../src/flight/requests.js');
const { base } = require('../src/flight/facts/surface-values.js');

const ROUTE_LC_AP = { from: 'LC', to: 'AP', flow: 'outbound', controlAt: 'AIRBORNE', frequency: 'contact', release: true };
const request = (over = {}) => openRequest({ id: 'r1', subjectId: 'f1', fact: 'clearance', transition: { kind: 'released', args: {} },
  from: 'system', to: 'AP', basedOnVersion: 0, ...over });
const handoff = (to = 'AP') => request({ fact: 'control', from: 'LC', to,
  transition: { kind: 'agree', args: { receiving: { position: to }, route: ROUTE_LC_AP, trigger: 'AIRBORNE' } } });
const pointOut = (state) => ({ id: 'rel1', kind: 'pointOut', state, version: 0, values: {},
  parties: [{ role: 'flight', flightId: 'f1' }, { role: 'transferring', positionId: 'AP' }, { role: 'receiver', positionId: 'PAR' }] });
const agreed = (receiving) => ['TRANSFER_AGREED', { holder: 'LC', receiving, route: ROUTE_LC_AP, trigger: 'AIRBORNE' }];

const ROWS = [
  ['5-3-7 a: it identified the flight', { f1: { radarId: ['IDENTIFIED', { identifiedBy: 'AP' }] } }, 'AP', ['AP'], true],
  ['5-3-7 b: contact lost, still its identification', { f1: { radarId: ['CONTACT_LOST', { identifiedBy: 'AP' }] } }, 'AP', ['AP'], true],
  ['5-1-9; DES §5.2: radar service terminated ends the party-ness', { f1: { radarId: ['TERMINATED', { identifiedBy: null }] } }, 'AP', [], false],
  ['5-4-5, H205: offered the radar handoff', { f1: { control: ['HELD', { holder: 'LC' }] }, requests: [handoff('AP')] }, 'AP', ['AP', 'LC'], true],
  ['2-1-15: holds control', { f1: { control: ['HELD', { holder: 'GC' }] } }, 'GC', ['GC'], true],
  ['5-4-5: the receiving Position while the transfer is agreed', { f1: { control: agreed({ position: 'AP' }) } }, 'AP', ['AP', 'LC'], true],
  ['H213: an outside receiver is no Position', { f1: { control: agreed({ outside: 'ANKARA' }) } }, 'LC', ['LC'], true],
  ['2-1-17: the frequency was sent to it', { f1: { frequency: ['SENT', { position: 'AP', mode: 'CONTACT' }] } }, 'AP', ['AP'], true],
  ['2-1-17: the flight is on its frequency', { f1: { frequency: ['ON_FREQUENCY', { position: 'LC', mode: 'CONTACT' }] } }, 'LC', ['LC'], true],
  ['10-4-1, 5-2-4: lost on its frequency', { f1: { frequency: ['LOST', { position: 'LC', mode: 'CONTACT' }] } }, 'LC', ['LC'], true],
  ['2-1-17: sent to an outside frequency', { f1: { frequency: ['SENT', { outside: 'ANKARA', mode: 'CONTACT' }] } }, 'LC', [], false],
  ['DES §5.4, §11: the `to` of an open request', { requests: [request()] }, 'AP', ['AP'], true],
  ['DES §5.4: the `from` of an open request', { requests: [request({ from: 'OPS' })] }, 'OPS', ['AP', 'OPS'], true],
  ['DES §5.4: an answered request is no link', { requests: [{ ...request(), state: 'GRANTED' }] }, 'AP', [], false],
  ['DES §5.4: a request on another flight', { requests: [request({ subjectId: 'f2' })] }, 'AP', [], false],
  ['DES §5.5: a Position party of a live relation', { relations: [pointOut('PROPOSED')] }, 'PAR', ['AP', 'PAR'], true],
  ['DES §5.5: an ended relation is no link', { relations: [pointOut('ENDED')] }, 'PAR', [], false],
  // 3-10-5 g NOTE (V26-PLAN-PAR Q6, ADR 0190): the runway owner keeps an arrival cleared onto, or landed on, its runway
  ['3-10-5 g NOTE: cleared to land on its runway (by the PAR)', { f1: { control: ['HELD', { holder: 'PAR' }], surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }] } },
    'LC', ['LC', 'PAR'], true],
  ['3-10-5 g NOTE: landed on its runway', { f1: { control: ['HELD', { holder: 'PAR' }], surface: ['LANDED', { runwayEnd: 'LTAG/23', landingType: 'FULL_STOP' }] } },
    'LC', ['LC', 'PAR'], true],
  ['3-10-5 g NOTE: off the runway, taxiing in, no longer', { f1: { control: ['HELD', { holder: 'GC' }], surface: ['TAXIING', { afterLanding: true }] } },
    'LC', ['GC'], false],
  ['3-10-5 g NOTE: a missed approach (airborne again) is no longer the tower\'s', { f1: { control: ['HELD', { holder: 'PAR' }], surface: ['AIRBORNE'] } },
    'LC', ['PAR'], false],
  ['DES §5.1: a non-party sees nothing', { f1: { control: ['HELD', { holder: 'GC' }] } }, 'OPS', ['GC'], false],
  ['DES §5.1 life: an ENDED flight has no party', { f1: { control: ['HELD', { holder: 'GC' }] }, ended: ['f1'] }, 'GC', [], false],
];

test('party reasons (DES §5.1, §11)', () => {
  const ctx = engineCtx();
  for (const [name, setup, position, parties, sees] of ROWS) {
    const w = deepFreeze(engineWorld(setup));
    assert.deepStrictEqual(partiesOf(w, 'f1', ctx), parties, name);
    assert.equal(seesFlight(w, 'f1', position, ctx), sees, name);
  }
});

test('ADR 0175: the plan posting target is a party; unknown ids and places have none', () => {
  const ctx = engineCtx({ planTarget: (id) => (id === 'f1' ? 'CD' : null) });
  const w = deepFreeze(engineWorld());
  assert.deepStrictEqual(partiesOf(w, 'f1', ctx), ['CD']);
  assert.equal(seesFlight(w, 'f1', 'CD', ctx), true);
  assert.deepStrictEqual(partiesOf(w, 'f2', ctx), []);
  assert.deepStrictEqual(partiesOf(w, 'f9', ctx), []);
  assert.deepStrictEqual(partiesOf(w, 'R-7201', ctx), []);
  assert.equal(seesFlight(w, 'f1', undefined, ctx), false);
});

test('the plan posting target is a party only while nobody has the flight: it leaves the list of the Position that gave it on', () => {
  const ctx = engineCtx({ planTarget: () => 'CD' });
  const parties = (control) => partiesOf(deepFreeze(engineWorld({ f1: { control } })), 'f1', ctx);
  assert.deepStrictEqual(parties(['HELD', { holder: 'CD' }]), ['CD']);
  assert.deepStrictEqual(parties(['HELD', { holder: 'GC', movedVia: { from: 'CD', to: 'GC', flow: 'outbound' } }]), ['GC']);
});

test('visibleTo lists the flights a Position sees in id order; facilitiesSeeing is DES §5.1\'s Facility level', () => {
  const ctx = engineCtx();
  const w = deepFreeze(engineWorld({ f1: { control: ['HELD', { holder: 'AP' }] }, f3: { radarId: ['IDENTIFIED', { identifiedBy: 'AP' }] },
    f2: { control: ['HELD', { holder: 'GC' }] } }));
  assert.deepStrictEqual(visibleTo(w, 'AP', ctx), ['f1', 'f3']);
  assert.deepStrictEqual(visibleTo(w, 'OPS', ctx), []);
  assert.deepStrictEqual(facilitiesSeeing(w, 'f1', ctx), ['INCIRLIK']);
  assert.deepStrictEqual(facilitiesSeeing(engineWorld(), 'f1', ctx), []);
  const two = engineCtx({ roles: { LC: 'LC', CTR: 'CTR' }, facilityOf: (p) => ({ LC: 'INCIRLIK', CTR: 'CENTER' })[p] ?? null });
  assert.deepStrictEqual(facilitiesSeeing(engineWorld({ f1: { control: agreed({ position: 'CTR' }) } }), 'f1', two), ['CENTER', 'INCIRLIK']);
});

test('dimmed (DES §6.1, Q25): the holder while control is TRANSFER_AGREED; gone from it after the move', () => {
  const ctx = engineCtx();
  const during = deepFreeze(engineWorld({ f1: { control: agreed({ position: 'AP' }), frequency: ['ON_FREQUENCY', { position: 'LC', mode: 'CONTACT' }] } }));
  assert.equal(dimmedAt(during, 'f1', 'LC', ctx), true, 'the old holder waits for the trigger, dimmed');
  assert.equal(dimmedAt(during, 'f1', 'AP', ctx), false, 'the receiver is not dimmed');
  // Ruling (lane B): a request waiting for the holder's answer keeps it undimmed (2-1-18)
  const asked = deepFreeze(engineWorld({ f1: { control: agreed({ position: 'AP' }) }, requests: [request({ to: 'LC' })] }));
  assert.equal(dimmedAt(asked, 'f1', 'LC', ctx), false);
  // after the move (2-1-15 a 2): control HELD by AP, the frequency sent to AP: LC is no party any more
  const after = deepFreeze(engineWorld({ f1: { control: ['HELD', { holder: 'AP', movedVia: ROUTE_LC_AP }],
    frequency: ['SENT', { position: 'AP', mode: 'CONTACT' }] } }));
  assert.equal(seesFlight(after, 'f1', 'LC', ctx), false);
  assert.equal(dimmedAt(after, 'f1', 'LC', ctx), false);
  // ... unless another link keeps it, then shown undimmed (Q25)
  const pointed = deepFreeze(engineWorld({ f1: { control: ['HELD', { holder: 'AP', movedVia: ROUTE_LC_AP }] },
    relations: [{ ...pointOut('PROPOSED'), parties: [{ role: 'flight', flightId: 'f1' }, { role: 'transferring', positionId: 'AP' },
      { role: 'receiver', positionId: 'LC' }] }] }));
  assert.equal(seesFlight(pointed, 'f1', 'LC', ctx), true);
  assert.equal(dimmedAt(pointed, 'f1', 'LC', ctx), false);
});

test('dimmed (R1 M1, DES §6.1): not while the flight is on the ground at a field whose runway the holder owns', () => {
  const ctx = engineCtx();
  const S = (over) => base(over);
  // LC hands a departure holding short to AP (controlAt AIRBORNE): LC still lines it up and clears it (3-9-4, 3-9-6)
  const holding = deepFreeze(engineWorld({ f1: { surface: ['HOLDING_SHORT', S({ runwayEnd: 'LTAG/23', holdShort: ['LTAG/23'] })],
    control: agreed({ position: 'AP' }) } }));
  assert.equal(dimmedAt(holding, 'f1', 'LC', ctx), false, 'LC owns the runway it holds short of');
  // a taxiing departure with no runway end yet: its hold-short end names the field
  const taxiing = deepFreeze(engineWorld({ f1: { surface: ['TAXIING', S({ taxiRoute: ['A'], holdShort: ['LTAG/23'] })],
    control: agreed({ position: 'AP' }) } }));
  assert.equal(dimmedAt(taxiing, 'f1', 'LC', ctx), false);
  // GC hands a taxiing flight to LC: GC owns the movement area, not the runway, and is dimmed (Q25)
  const toLc = deepFreeze(engineWorld({ f1: { surface: ['TAXIING', S({ taxiRoute: ['A'], holdShort: ['LTAG/23'] })],
    control: ['TRANSFER_AGREED', { holder: 'GC', receiving: { position: 'LC' }, route: { from: 'GC', to: 'LC', flow: 'outbound' },
      trigger: 'CHECK_IN' }] } }));
  assert.equal(dimmedAt(toLc, 'f1', 'GC', ctx), true);
  // airborne, the flight has left the tower: dimmed until control moves (Q25)
  const airborne = deepFreeze(engineWorld({ f1: { surface: ['AIRBORNE', S({ departedFrom: 'LTAG' })], control: agreed({ position: 'AP' }) } }));
  assert.equal(dimmedAt(airborne, 'f1', 'LC', ctx), true);
});

test('3-10-5 g NOTE: the runway owner of another field\'s end, and an end nobody owns (untowered), name nobody', () => {
  const w = deepFreeze(engineWorld({ f1: { surface: ['CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }] } }));
  assert.deepStrictEqual(partiesOf(w, 'f1', engineCtx({ runwayOwner: () => null })), []);
  assert.deepStrictEqual(partiesOf(w, 'f1', engineCtx({ fieldOf: () => null })), []);
});
