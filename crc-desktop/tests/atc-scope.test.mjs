/* The ATC scope in the STARS scheme (crc-sync's docs/adr/0088; decisions H41,
 * H47, H48, H50, H71). track-label.js writes the block, atc-scope.js decides
 * the controller's relation to a contact and what that shows. Both are pure
 * enough to pin here without a map.
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import './helpers/client-env.mjs';
import * as A from '../app/public/js/atc-scope.js';
import { atcRelation } from '../app/public/js/atc-relation.js';
import * as L from '../app/public/js/track-label.js';
import { settings } from '../app/public/js/settings.js';
import { _setCoverageRadars, _setCoverageDatalink } from '../app/public/js/picture.js';

settings.transitionAltFt = 18000;

const P = A.ATC_PALETTES.MAP;
const LETTERS = { LC: 'T', AP: 'A', CTR: 'C', TAC_C2: 'M', S15L: '15L' };
const letterOf = (p) => LETTERS[p] || null;
const APP = new Set(['AP']);

function contact(over = {}) {
  return {
    id: '7', domain: 'AIR', onGround: false, scheme: 'ATC', sources: ['PRIMARY', 'SSR'],
    label: { callsign: 'VIPER11', source: 'FLIGHT_DATA', tag: null, trackNumber: 'TN00007' },
    type: 'F16', ssr: { code: '4521', ident: false, emergency: null },
    altitude: { ft: 12000, ref: 'QNH', source: 'MODE_C' }, dl: null, iffOverride: null, ...over,
  };
}
const held = (holder, receiving = null) => ({ id: 'f1', facts: { control: { state: receiving ? 'TRANSFER_AGREED' : 'HELD', values: { holder, receiving } } } });
const offer = (from, to) => ({ id: 'r1', subjectId: 'f1', fact: 'control', from, to, state: 'OPEN', transition: { kind: 'agree', args: {} } });
const askPo = (from, to, state = 'OPEN') => ({ id: 'r2', subjectId: 'f1', relation: { kind: 'pointOut', id: 'rel1' }, from, to, state, transition: { kind: 'approve', args: {} } });
const po = (from, to, state = 'APPROVED') => ({ id: 'rel1', kind: 'pointOut', state, parties: [{ role: 'flight', flightId: 'f1' }, { role: 'transferring', positionId: from }, { role: 'receiver', positionId: to }] });
/** The relation as the scope sees it at `now`: with the memory of whose it was. */
const seen = (record, acting, around, now = 1000) => A.atcNoteOwnership(atcRelation(record, around, acting, letterOf), now);
const env = (over = {}) => ({ palette: P, now: 1000, alerts: [], coast: false, ...over });
const text = (lines) => lines.map(l => l.map(s => s.text).join('')).join('\n');

test.beforeEach(() => A._resetAtcScopeForTest());

// ── The block text (track-label.js) ───────────────────────────────────────

test('ATC text: Mode C in hundreds only, speed in tens, two-letter emergencies', () => {
  assert.equal(L.atcAltitude(contact()), '120');
  assert.equal(L.atcAltitude(contact({ altitude: { ft: 25000, source: 'RADAR' } })), '', 'a STARS altitude is Mode C only');
  assert.equal(L.atcSpeed(283), '28');
  assert.equal(L.atcSpeed(45), '05');
  assert.equal(L.atcEmergencyTag(contact({ ssr: { code: '7700', emergency: 'GENERAL' } })), 'EM');
  assert.equal(L.atcEmergencyTag(contact({ ssr: { code: '7600', emergency: 'RADIO' } })), 'RF');
  assert.equal(L.atcEmergencyTag(contact({ ssr: { code: '7500', emergency: 'HIJACK' } })), 'HJ');
});

test('the assigned line carries a trend toward the assigned altitude, and the typed heading', () => {
  assert.equal(L.atcAssignedText({ altFt: 6000, hdg: 250 }, 12000), 'A060↓ H250');
  assert.equal(L.atcAssignedText({ altFt: 18000, hdg: null }, 12000), 'A180↑');
  assert.equal(L.atcAssignedText({ altFt: 6000, hdg: null }, 6100), 'A060', 'level at it: no arrow');
  assert.equal(L.atcAssignedText({ altFt: null, hdg: 5 }, null), 'H005');
  assert.equal(L.atcAssignedText(null, 1000), '');
});

test('FDB: indicators, callsign, altitude with speed / type time-share, assigned', () => {
  const v = { kind: 'FDB', line0: [{ text: 'HDG230', color: '#E0A83C' }], l1Suffix: [], recipient: '' };
  const speed = L.atcBlockLines(contact(), v, { speedKt: 283, assigned: { altFt: 6000, hdg: 250 } });
  assert.equal(text(speed), 'HDG230\nVIPER11\n120 28\nA060↓ H250');
  assert.equal(speed[0][0].color, '#E0A83C');
  const type = L.atcBlockLines(contact(), v, { speedKt: 283, typePhase: true });
  assert.equal(text(type), 'HDG230\nVIPER11\n120 F16');
});

test('FDB: the handoff recipient sits mid line 2; PO follows the callsign; CST replaces the altitude', () => {
  const v = { kind: 'FDB', line0: [], l1Suffix: [{ text: 'POA' }], recipient: 'A' };
  assert.equal(text(L.atcBlockLines(contact(), v, { speedKt: 320 })), 'VIPER11 POA\n120 A 32');
  const coast = { kind: 'FDB', line0: [], l1Suffix: [], recipient: '', coast: true };
  assert.equal(text(L.atcBlockLines(contact(), coast, { speedKt: 230 })), 'VIPER11\nCST 23');
});

test('PDB is altitude and speed; LDB is code (or tag) and altitude; NONE carries only its indicators', () => {
  assert.equal(text(L.atcBlockLines(contact(), { kind: 'PDB', line0: [] }, { speedKt: 450 })), '120 45');
  const uncorrelated = contact({ label: { callsign: null, source: null, tag: null, trackNumber: 'TN1' } });
  assert.equal(text(L.atcBlockLines(uncorrelated, { kind: 'LDB', line0: [] }, {})), '4521\n120');
  const tagged = contact({ label: { callsign: 'BANDIT', source: 'TAG', tag: 'BANDIT', trackNumber: 'TN1' } });
  assert.equal(text(L.atcBlockLines(tagged, { kind: 'LDB', line0: [] }, {})), 'BANDIT\n120');
  assert.equal(text(L.atcBlockLines(uncorrelated, { kind: 'NONE', line0: [{ text: 'SA', color: '#FFFF00' }] }, {})), 'SA');
  assert.deepEqual(L.atcBlockLines(uncorrelated, { kind: 'NONE', line0: [] }, {}), []);
});

test('ident flashes ID in place of the type/speed', () => {
  const t = contact({ ssr: { code: '4521', ident: true, emergency: null } });
  const lines = L.atcBlockLines(t, { kind: 'FDB', line0: [], l1Suffix: [] }, { speedKt: 280 });
  const id = lines[1].find(s => s.text === 'ID');
  assert.ok(id && id.blink);
});

// ── The relation (atc-relation.js) as a block ───────────────────────────────────────────

test('uncorrelated: `*` with an LDB when squawking, `+` and no block when primary only', () => {
  const unc = contact({ label: { callsign: null, source: null, trackNumber: 'TN1' } });
  const rel = seen(null, APP);
  assert.equal(rel.associated, false);
  let v = A.atcView(unc, rel, env());
  assert.deepEqual([v.kind, v.posChar, v.color], ['LDB', '*', P.other]);
  const prim = { ...unc, sources: ['PRIMARY'], ssr: null, altitude: null };
  v = A.atcView(prim, seen(null, APP), env());
  assert.deepEqual([v.kind, v.posChar], ['NONE', '+']);
});

test('mine -> white FDB with my letter; someone else\'s -> green PDB with theirs; nobody\'s -> green PDB with `*`', () => {
  let rel = seen(held('AP'), APP);
  let v = A.atcView(contact(), rel, env());
  assert.deepEqual([rel.mine, v.kind, v.color, v.posChar], [true, 'FDB', P.own, 'A']);
  rel = seen({ ...held('CTR'), id: 'f3' }, APP);
  v = A.atcView(contact(), rel, env());
  assert.deepEqual([rel.mine, v.kind, v.color, v.posChar], [false, 'PDB', P.other, 'C']);
  assert.equal(v.opacity, P.otherOpacity);
  assert.equal(A.atcView(contact(), seen({ ...held('S15L'), id: 'f4' }, APP), env()).posChar, '15L', 'a sector Position has three');
  v = A.atcView(contact(), seen({ ...held(null), id: 'f2' }, APP), env());
  assert.deepEqual([v.kind, v.color, v.posChar], ['PDB', P.other, '*']);
});

test('a handoff to me: flashing white FDB, still the sender\'s letter; accepting it is a click on the target', () => {
  const rel = seen(held('CTR'), APP, { requests: [offer('CTR', 'AP')] });
  const v = A.atcView(contact(), rel, env());
  assert.deepEqual([v.kind, v.color, v.blinkBlock, v.posChar], ['FDB', P.own, true, 'C']);
  const accepted = [];
  assert.equal(A.atcApplyClick(contact(), rel, 1000, { accept: r => accepted.push(r.id) }), 'ACCEPT_HANDOFF');
  assert.deepEqual(accepted, ['r1']);
});

test('the sender side: recipient letter while offered; after an accept it saw, a 5 s blink, then click green, click PDB', () => {
  const CTR = new Set(['CTR']);
  let rel = seen(held('CTR'), CTR, { requests: [offer('CTR', 'AP')] });
  let v = A.atcView(contact(), rel, env({ now: 1000 }));
  assert.deepEqual([v.kind, v.color, v.recipient, v.posChar], ['FDB', P.own, 'A', 'C']);

  rel = seen(held('CTR', { position: 'AP' }), CTR, {}, 2000); // accepted, control moves later
  v = A.atcView(contact(), rel, env({ now: 2000 }));
  assert.deepEqual([rel.mine, v.kind, v.color, v.blinkBlock, v.posChar], [false, 'FDB', P.own, true, 'A']);
  v = A.atcView(contact(), rel, env({ now: 2000 + A.ATC_SENDER_BLINK_MS }));
  assert.deepEqual([v.kind, v.color, v.blinkBlock], ['FDB', P.own, false], 'the blink ends by itself');
  assert.equal(A.atcApplyClick(contact(), rel, 8000), 'HANDOFF_GREEN');
  assert.equal(A.atcView(contact(), rel, env({ now: 8000 })).color, P.other);
  assert.equal(A.atcApplyClick(contact(), rel, 9000), 'HANDOFF_PDB');
  assert.equal(A.atcView(contact(), rel, env({ now: 9000 })).kind, 'PDB');
  rel = seen(held('AP'), CTR, {}, 10000); // control moved: the same handoff, so no second blink
  v = A.atcView(contact(), rel, env({ now: 10000 }));
  assert.deepEqual([v.kind, v.blinkBlock], ['PDB', false]);
});

test('an accept this scope did not see happen does not blink: a reconnect shows the settled picture', () => {
  const v = A.atcView(contact(), seen(held('CTR', { position: 'AP' }), new Set(['CTR'])), env());
  assert.deepEqual([v.kind, v.blinkBlock], ['PDB', false]);
});

test('a target bound to another flight does not blink for the flight it was bound to before', () => {
  seen(held('AP'), APP, {}, 1000);
  const v = A.atcView(contact(), seen({ ...held('CTR'), id: 'f2' }, APP, {}, 2000), env({ now: 2000 }));
  assert.deepEqual([v.kind, v.blinkBlock], ['PDB', false]);
});

test('a point-out to me: flashing yellow PO; approved -> steady yellow; then green FDB; then PDB', () => {
  let rel = seen(held('LC'), APP, { requests: [askPo('LC', 'AP')], relations: [po('LC', 'AP', 'PROPOSED')] });
  let v = A.atcView(contact(), rel, env());
  assert.deepEqual([v.kind, v.color, v.blinkBlock, v.posChar, v.l1Suffix[0].text], ['FDB', P.pointout, true, 'T', 'PO'], 'the owner stays TWR');
  const accepted = [];
  assert.equal(A.atcApplyClick(contact(), rel, 1500, { accept: r => accepted.push(r.id) }), 'ACCEPT_POINT_OUT');
  assert.deepEqual(accepted, ['r2']);
  rel = seen(held('LC'), APP, { relations: [po('LC', 'AP')] });
  v = A.atcView(contact(), rel, env({ now: 2000 }));
  assert.deepEqual([v.kind, v.color, v.blinkBlock], ['FDB', P.pointout, false]);
  assert.equal(A.atcApplyClick(contact(), rel, 3000), 'POINT_OUT_GREEN');
  assert.deepEqual([A.atcView(contact(), rel, env()).kind, A.atcView(contact(), rel, env()).color], ['FDB', P.other]);
  assert.equal(A.atcApplyClick(contact(), rel, 4000), 'POINT_OUT_PDB');
  assert.equal(A.atcView(contact(), rel, env()).kind, 'PDB');
});

test('the point-out sender: PO+recipient while asked; PO blinks after the approval; UN flashes on a refusal until clicked', () => {
  const TWR = new Set(['LC']);
  const asked = { requests: [askPo('LC', 'AP')], relations: [po('LC', 'AP', 'PROPOSED')] };
  let v = A.atcView(contact(), seen(held('LC'), TWR, asked), env({ now: 1000 }));
  assert.deepEqual([v.kind, v.color, v.l1Suffix.map(x => x.text)], ['FDB', P.own, ['POA']]);
  v = A.atcView(contact(), seen(held('LC'), TWR, { relations: [po('LC', 'AP')] }), env({ now: 2000 }));
  assert.deepEqual(v.l1Suffix.map(x => [x.text, x.blink]), [['PO', true]]);

  A._resetAtcScopeForTest();
  A.atcView(contact(), seen(held('LC'), TWR, asked), env({ now: 1000 }));
  const rel = seen(held('LC'), TWR, { requests: [askPo('LC', 'AP', 'REFUSED')] });
  v = A.atcView(contact(), rel, env({ now: 2000 }));
  assert.deepEqual(v.l1Suffix.map(x => [x.text, x.blink]), [['UN', true]]);
  assert.equal(A.atcApplyClick(contact(), rel, 3000), 'ACK_UNABLE');
  assert.deepEqual(A.atcView(contact(), rel, env({ now: 3000 })).l1Suffix, []);
});

test('H47: a declared hostile gets a steady yellow SA; a primary-only one gets a block of just SA', () => {
  const t = contact({ label: { callsign: null, source: null, trackNumber: 'TN31' }, sources: ['PRIMARY'], ssr: null, altitude: null, iffOverride: 'hostile' });
  const v = A.atcView(t, seen(null, APP), env());
  assert.deepEqual([v.kind, v.posChar], ['NONE', '+']);
  assert.deepEqual(v.line0, [{ text: 'SA', color: P.sa, blink: false }]);
  assert.equal(text(L.atcBlockLines(t, v, {})), 'SA');
  const bandit = { ...t, iffOverride: 'bandit' };
  assert.deepEqual(A.atcView(bandit, seen(null, APP), env()).line0, [], 'hostile only (H71 default)');
});

test('line 0 the STARS way: EM, the alerts (CA, MCI, LA, RWY) red, MF yellow, SA steady; red and yellow force an FDB', () => {
  A._resetAtcScopeForTest();
  const t = contact({ ssr: { code: '7700', ident: false, emergency: 'GENERAL' }, iffOverride: 'hostile' });
  const rel = seen(held('CTR'), APP);
  const alerts = [{ id: 'c1', kind: 'CA' }, { id: 'l1', kind: 'LA' }, { id: 'a1', kind: 'ARV' }];
  const v = A.atcView(t, rel, env({ alerts, flightMark: 'MF' }));
  assert.deepEqual(v.line0.map(x => [x.text, x.color]), [['EM', P.alert], ['CA', P.alert], ['LA', P.alert], ['RWY', P.alert], ['MF', P.sa], ['SA', P.sa]]);
  assert.deepEqual([v.kind, v.color], ['FDB', P.other], 'forced, but still someone else\'s');
  assert.equal(A.atcView(contact(), rel, env({ flightMark: 'MF' })).kind, 'FDB', 'MF alone forces it too');
  assert.equal(A.atcView(contact(), rel, env({ flightMark: 'EM' })).line0[0].text, 'EM', 'the flight\'s emergency fact without the code');
  assert.deepEqual(A.atcView(contact({ ssr: { code: '7400', emergency: 'LOST_LINK' } }), rel, env()).line0.map(x => x.text), ['LL']);
});

test('line 0 flashes for the display time from when this scope first saw it, or until acknowledged, then steady', () => {
  A._resetAtcScopeForTest();
  const rel = seen(held('CTR'), APP);
  const at = (now) => A.atcView(contact(), rel, env({ now, flashMs: 5000, alerts: [{ id: 'c1', kind: 'CA' }] })).line0[0].blink;
  assert.equal(at(1000), true, 'first seen at 1000');
  assert.equal(at(5999), true);
  assert.equal(at(6000), false, 'steady after the display time');
  A._resetAtcScopeForTest();
  assert.equal(at(1000), true);
  assert.equal(A.atcApplyClick(contact(), rel, 1001, { alerts: ['c1'] }), 'ACK_ALERT');
  assert.equal(at(1002), false, 'acknowledged: steady at once');
});

test('a click acknowledges a new received code with the alerts; the next click goes on (S4 Task 9)', () => {
  A._resetAtcScopeForTest();
  const rel = seen(held('CTR'), APP);
  assert.equal(A.atcApplyClick(contact(), rel, 0, { receivedKey: 'RC:7:4521' }), 'ACK_ALERT');
  assert.notEqual(A.atcApplyClick(contact(), rel, 1, { receivedKey: 'RC:7:4521' }), 'ACK_ALERT', 'acknowledged once');
  assert.equal(A.atcApplyClick(contact(), rel, 2, { receivedKey: 'RC:7:4522' }), 'ACK_ALERT', 'another code flashes again');
});

test('a suppressed alert is not drawn at all; no SAA, no conformance tag', () => {
  A._resetAtcScopeForTest();
  const rel = seen(held('CTR'), APP);
  const v = A.atcView(contact(), rel, env({ alerts: [{ id: 'c1', kind: 'CA', suppressed: true }], airspace: ['x'], conform: { tag: 'HDG072', color: '#E0A83C' } }));
  assert.deepEqual(v.line0, []);
  assert.equal(v.kind, 'PDB', 'nothing forces the block');
});

test('a click on someone else\'s PDB opens it into an FDB, and another closes it', () => {
  const rel = seen(held('CTR'), APP);
  assert.equal(A.atcApplyClick(contact(), rel, 1), 'EXPAND');
  assert.equal(A.atcView(contact(), rel, env()).kind, 'FDB');
  assert.equal(A.atcApplyClick(contact(), rel, 2), 'COLLAPSE');
  assert.equal(A.atcView(contact(), rel, env()).kind, 'PDB');
});

test('coast: a correlated contact loses its disc; an uncorrelated one never coasts', () => {
  const rel = seen(held('AP'), APP);
  const v = A.atcView(contact(), rel, env({ coast: true }));
  assert.deepEqual([v.coast, v.disc, v.posChar], [true, false, 'A']);
  const unc = contact({ label: { callsign: null, source: null, trackNumber: 'TN1' } });
  assert.equal(A.atcView(unc, seen(null, APP), env({ coast: true })).disc, true);
});

test('the black scope needs the setting off AND an ATC-only session (H71 question 1)', () => {
  _setCoverageDatalink(false);
  _setCoverageRadars([{ presentation: 'ATC', sweepMs: 3000 }, { presentation: 'ATC', sweepMs: 2000 }]);
  settings.atcMapBackground = undefined;
  assert.equal(A.atcBlackScope(), false, 'on by default');
  settings.atcMapBackground = false;
  assert.equal(A.atcBlackScope(), true);
  assert.equal(A.atcPalette().name, 'BLACK');
  assert.equal(A.atcCoastAfterMs(), 6000, 'two of the slowest ATC radar\'s sweeps');
  _setCoverageRadars([{ presentation: 'ATC' }, { presentation: 'TACTICAL' }]);
  assert.equal(A.atcBlackScope(), false, 'a mixed session keeps the map');
  _setCoverageRadars([{ presentation: 'ATC' }]);
  _setCoverageDatalink(true);
  assert.equal(A.atcBlackScope(), false, 'the datalink is tactical');
  delete settings.atcMapBackground;
  _setCoverageRadars([]); _setCoverageDatalink(false);
});

test('a transfer without an offer (LC -> AP inside a Facility) blinks at the sender like an accepted handoff', () => {
  const TWR = new Set(['LC']);
  let rel = seen(held('LC'), TWR, {}, 1000);
  assert.equal(A.atcView(contact(), rel, env({ now: 1000 })).color, P.own);
  rel = seen(held('AP'), TWR, {}, 2000);
  let v = A.atcView(contact(), rel, env({ now: 2000 }));
  assert.deepEqual([v.kind, v.color, v.blinkBlock, v.posChar], ['FDB', P.own, true, 'A']);
  assert.equal(A.atcApplyClick(contact(), rel, 9000), 'HANDOFF_GREEN');
  assert.equal(A.atcApplyClick(contact(), rel, 9500), 'HANDOFF_PDB');
  v = A.atcView(contact(), rel, env({ now: 9600 }));
  assert.equal(v.kind, 'PDB');
  // First seen already AP's: no blink.
  A._resetAtcScopeForTest();
  rel = seen(held('AP'), TWR, {}, 1000);
  assert.equal(A.atcView(contact(), rel, env()).kind, 'PDB');
});

test('on an Approach map the character on the blue disc is green whoever has the flight; the block keeps its colour', () => {
  const on = env({ palette: A.ATC_PALETTES.APPROACH }), green = A.ATC_PALETTES.BLACK.other;
  const mine = A.atcView(contact(), seen(held('AP'), APP), on);
  const theirs = A.atcView(contact(), seen({ ...held('CTR'), id: 'f2' }, APP), on);
  const star = A.atcView(contact(), seen(null, APP), on);
  const plus = A.atcView(contact({ sources: ['PSR'] }), seen(null, APP), on);
  assert.deepEqual([star.posChar, plus.posChar], ['*', '+']);
  assert.deepEqual([mine, theirs, star, plus].map(v => v.posColor), [green, green, green, green]);
  assert.equal(mine.color, A.ATC_PALETTES.APPROACH.own);
});
