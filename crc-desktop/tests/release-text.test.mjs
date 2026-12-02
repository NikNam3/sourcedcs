/* DES-RELEASE-2 client lane (crc-sync docs/adr/0174): the release texts and who sees what. */

import test from 'node:test';
import assert from 'node:assert/strict';
import { releaseFieldText, releaseFieldShown, releaseFieldAttn, offersRequestRelease, releaseLineModel, cardTypeText, waitedText } from '../app/public/js/panels/efsp/release/release-text.js';
import { controllerAt, showsSwitchRow, cardsAt, linesAt, waitingAt, releaseBaysOf, noticeAudience } from '../app/public/js/panels/efsp/release/release-rules.js';

const T = (h, m) => Date.UTC(2026, 0, 1, h, m);
const st = (o) => ({ state: 'RELEASED', source: 'ANSWER', releaseTimeUtc: null, voidTimeUtc: null, expectDelayMin: null, requested: false, void: false, revoked: false, ...o });

test('14A texts: RELL, RELL hhmm, REL hhmm, HOLD +N, HOLD, EDCT, CFR', () => {
  assert.equal(releaseFieldText(st({})), 'RELL');
  assert.equal(releaseFieldText(st({ voidTimeUtc: T(14, 32) })), 'RELL 1432');
  assert.equal(releaseFieldText(st({ state: 'RELEASE_TIME', releaseTimeUtc: T(14, 40) })), 'REL 1440');
  assert.equal(releaseFieldText(st({ state: 'HOLD_FOR_RELEASE', expectDelayMin: 10 })), 'HOLD +10');
  assert.equal(releaseFieldText(st({ state: 'HOLD_FOR_RELEASE', expectDelayMin: 0 })), 'HOLD +0', 'zero minutes is a value');
  assert.equal(releaseFieldText(st({ state: 'RELEASE_REQUIRED', source: 'ON_REQ' })), 'HOLD');
  assert.equal(releaseFieldText(st({ state: 'EDCT', source: 'TIME' })), 'EDCT');
  assert.equal(releaseFieldText(st({ state: 'CALL_FOR_RELEASE', source: 'TIME' })), 'CFR');
  assert.equal(releaseFieldText(null), '');
});

test('14A shown unless AUTO or SELF; amber only when void or taken back', () => {
  assert.equal(releaseFieldShown(st({ source: 'AUTO' })), false);
  assert.equal(releaseFieldShown(st({ source: 'SELF' })), false);
  assert.equal(releaseFieldShown(st({})), true);
  assert.equal(releaseFieldAttn(st({})), false);
  assert.equal(releaseFieldAttn(st({ void: true })), true);
  assert.equal(releaseFieldAttn(st({ state: 'HOLD_FOR_RELEASE', revoked: true })), true);
});

test('REQ REL only when not asked and (release required or void); never for SELF or CD\'s times', () => {
  assert.equal(offersRequestRelease(st({ state: 'RELEASE_REQUIRED', source: 'ON_REQ' })), true);
  assert.equal(offersRequestRelease(st({ state: 'RELEASE_REQUIRED', source: 'ON_REQ', requested: true })), false);
  assert.equal(offersRequestRelease(st({ void: true })), true);
  assert.equal(offersRequestRelease(st({})), false);
  assert.equal(offersRequestRelease(st({ state: 'EDCT', source: 'TIME' })), false);
  assert.equal(offersRequestRelease(st({ source: 'SELF' })), false);
});

const ap = { facilityId: 'INCIRLIK', positionId: 'AP' };
const field = { facilityId: 'INCIRLIK', airportIcao: 'LTAG', runwayEnds: ['05', '23'], modes: { '05': 'AUTO', 23: 'ON_REQ' }, releasePositions: [ap], towerPositions: [{ facilityId: 'INCIRLIK', positionId: 'LC' }] };
const positions = (map) => ({ positionOf: (id) => (map[id] ? { primary: { controllerId: map[id] } } : null), consolidationOf: (id) => ({ LC: ['GC', 'CD'] }[id] || []) });

test('the switch row shows only while a tower Position is held by another controller (consolidation counts)', () => {
  assert.equal(showsSwitchRow(field, 'AP', 'me', positions({ AP: 'me', LC: 'me' })), false, 'whole stack');
  assert.equal(showsSwitchRow(field, 'AP', 'me', positions({ AP: 'me', LC: 'tower' })), true, 'split');
  assert.equal(showsSwitchRow(field, 'AP', 'me', positions({ AP: 'me', GC: 'me' })), false, 'LC unstaffed, its hat at my GC');
  assert.equal(showsSwitchRow(field, 'AP', 'me', positions({ AP: 'me', CD: 'tower' })), true, 'LC\'s hat at another controller');
  assert.equal(showsSwitchRow(field, 'AP', 'me', positions({ AP: 'me' })), false, 'nobody in the tower');
  assert.equal(showsSwitchRow(field, 'CTR', 'me', positions({ CTR: 'me', LC: 'tower' })), false, 'not a release Position of this field');
  assert.equal(controllerAt('LC', positions({ CD: 'x' })), 'x');
});

test('cards and lines at a release Position; a reopened line is a card; the tab counts OPEN only', () => {
  const r = (id, state, at = 1, extra = {}) => ({ flightDataId: id, state, requestedAt: at, releasePositions: [ap], answer: { at }, ...extra });
  const all = [r('a', 'OPEN', 2), r('b', 'HOLD', 1), r('c', 'RELEASED', 5), r('d', 'RELEASE_TIME', 7), { ...r('e', 'OPEN'), releasePositions: [{ facilityId: 'CENTER', positionId: 'CTR' }] }];
  assert.deepEqual(cardsAt(all, 'AP').map(x => x.flightDataId), ['b', 'a']);
  assert.deepEqual(linesAt(all, 'AP').map(x => x.flightDataId), ['d', 'c']);
  assert.deepEqual(cardsAt(all, 'AP', new Set(['c'])).map(x => x.flightDataId), ['b', 'a', 'c']);
  assert.equal(waitingAt(all, 'AP'), 1);
  assert.equal(waitingAt(all, 'CTR'), 1);
});

test('the release section mounts on the departures Bay, else the Position\'s first', () => {
  const bays = [{ bayId: 'ap-inbound', positionId: 'AP', impliesState: 'INBOUND' }, { bayId: 'ap-departures', positionId: 'AP', impliesState: 'HANDED_OFF' }, { bayId: 'ap-overflight', positionId: 'AP', holdsStripType: 'OVERFLIGHT' }];
  assert.deepEqual(releaseBaysOf(bays, 'AP', [field]).map(b => b.bayId), ['ap-departures']);
  assert.deepEqual(releaseBaysOf(bays.slice(0, 1), 'AP', [field]).map(b => b.bayId), ['ap-inbound']);
  assert.deepEqual(releaseBaysOf(bays, 'LC', [field]), []);
});

test('the switch-change line goes to the field\'s tower and CD, not to a release Position holder', () => {
  const deps = { roleOf: (id) => id, positionsWithRole: (f, role) => (role === 'CD' ? ['CD'] : []), cdRole: 'CD' };
  assert.equal(noticeAudience(field, ['LC'], deps), true);
  assert.equal(noticeAudience(field, ['CD'], deps), true);
  assert.equal(noticeAudience(field, ['GC'], deps), false);
  assert.equal(noticeAudience(field, ['CD', 'AP'], deps), false);
});

test('a line, the card\'s type and the waiting time', () => {
  const line = releaseLineModel({ flightDataId: 'f', state: 'RELEASED', runwayEnd: '23', flight: { acid: 'VIPER11' }, answer: { heading: '270', altitude: '050', voidTimeUtc: T(14, 32), at: T(14, 26) } }, T(14, 30));
  assert.deepEqual(line, { acid: 'VIPER11', runway: 'RWY 23', restrictions: '270 / 050', voidText: 'void 1432', when: 'released 1426', attn: false });
  assert.equal(releaseLineModel({ flightDataId: 'f', state: 'RELEASED', answer: { voidTimeUtc: T(14, 20) } }, T(14, 30)).attn, true);
  assert.equal(cardTypeText({ flightSize: 2, aircraftType: 'F16' }), '2/F16');
  assert.equal(waitedText(0, 72000), '1:12');
});
