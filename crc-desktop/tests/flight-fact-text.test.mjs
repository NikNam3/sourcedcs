/* A flight record as strip text (STATE-MODEL-PLAN-S3 Task 7). The table has one row or more per state of every fact
   crc-sync registers: a state added there without a text here fails. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { altFieldText, factText, instructionText, previousText, routeText } from '../app/public/js/panels/flight/fact-text.js';
import { marksOf, requestButton, runwayChip } from '../app/public/js/panels/flight/strip-marks.js';
import { stripReceivedCode } from '../app/public/js/panels/flight/strip-model.js';
import { wordNote } from '../app/public/js/panels/flight/word-notes.js';
import { wireKit } from '../../crc-sync/tests/helpers/flight-wire-kit.mjs';

const require = createRequire(import.meta.url);
const { FLIGHT_FACTS } = require('../../crc-sync/src/flight/facts/index.js');
const { newFlight } = require('../../crc-sync/src/flight/record.js');
const { GRAMMARS } = require('../../crc-sync/src/flight/grammar/index.js');

const at = (hh, mm) => Date.UTC(2026, 5, 1, hh, mm);
/** VIPER11 as the wire sends it, LC holding control, with these facts over the first ones. */
function flight(facts = {}, over = {}) {
  const f = structuredClone(newFlight({ id: 'f1', callsign: 'VIPER11', rules: 'IFR', beacon: '4001',
    aircraft: { type: 'F16', wake: 'L', military: true }, init: { surface: { airborne: false } } }));
  const all = { control: ['HELD', { holder: 'LC' }], ...facts };
  for (const [name, [state, values = {}]] of Object.entries(all)) f.facts[name] = { state, values: { ...f.facts[name].values, ...values }, version: 1 };
  return { ...f, filed: null, planNote: null, ...over };
}
const marks = (f, hat = 'LC', over = {}) => marksOf(f, [hat].flat(), { requests: [], relations: [], nameOf: (id) => ({ f2: 'COLT21' })[id] ?? null, ...over });
const said = (f, ...rest) => marks(f, ...rest).map(m => `${m.text}${m.tone === 'quiet' ? '' : ` (${m.tone})`}`).join(', ');

const APP = { type: 'ILS', start: null, joins: null, runwayEnd: 'LTAG/05', straightIn: false, circling: false, sidestep: false, maintainUntilEstablished: null };
const HOLD = { fix: 'TARSU', dir: 'N', legNm: null, legMin: null, turns: 'R', efc: at(15, 10), noDelay: false, via: null };
const T = 'text'; const M = 'marks'; const I = 'instruction';
// [fact, state, values, where it is read, what it says]
const ROWS = [
  ['surface', 'PARKED', {}, T, ''],
  ['surface', 'TAXIING', { taxiRoute: ['A', 'B'], holdShort: ['LTAG/05'] }, T, 'T A B 05'],
  ['surface', 'TAXIING', { taxiRoute: ['A', 'B'], holdShort: [], stand: '71' }, T, 'T A B PRK 71'],
  ['surface', 'TAXIING', { taxiRoute: ['A'] }, T, 'T A'],
  ['surface', 'TAXIING', { taxiRoute: ['A'], crossing: ['LTAG/05'], held: true }, T, 'HP T A CR 05'],
  ['surface', 'HOLDING_SHORT', { runwayEnd: 'LTAG/05' }, T, 'HS 05'],
  ['surface', 'LUAW', { runwayEnd: 'LTAG/05', intersection: 'C' }, T, 'W 05 @C'],
  ['surface', 'CLEARED_FOR_TAKEOFF', { runwayEnd: 'LTAG/05' }, T, 'TO 05'],
  ['surface', 'AIRBORNE', {}, T, ''],
  ['surface', 'AIRBORNE', { continue: true, runwayEnd: 'LTAG/05' }, T, 'CONT 05'],
  ['surface', 'CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'FULL_STOP' }, T, 'LD 05'],
  ['surface', 'CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'TOUCH_AND_GO' }, T, 'TG 05'],
  ['surface', 'CLEARED_TO_LAND', { runwayEnd: 'LTAG/05', landingType: 'LOW_APPROACH', restrictedLowApproach: true }, T, 'LA 05 RSTR'],
  ['surface', 'LANDED', { runwayEnd: 'LTAG/05' }, T, 'LND 05'],
  ['clearance', 'NONE', {}, T, ''],
  ['clearance', 'CLEARED', { asFiled: true }, T, 'C'],
  ['clearance', 'CLEARED', { route: ['TARSU'] }, T, 'C VIA'],
  ['clearance', 'HOLD_FOR_RELEASE', { asFiled: true }, T, 'C HFR'],
  ['clearance', 'HOLD_FOR_RELEASE', { asFiled: true, expectedDelay: 10 }, T, 'C HFR 10M'],
  ['clearance', 'RELEASED', { asFiled: true, releaseAt: at(14, 32), voidAt: at(14, 45) }, T, 'C REL @1432 VOID 1445'],
  ['clearance', 'RELEASED', { route: ['TARSU'] }, T, 'C VIA REL'],
  ['clearance', 'VOID_PASSED', { asFiled: true, voidAt: at(14, 45) }, T, 'C VOID 1445'],
  ['vertical', 'ASSIGNED', {}, T, ''],
  ['vertical', 'ASSIGNED', { alt: 50 }, T, '050'],
  ['vertical', 'ASSIGNED', { alt: 240, expectAlt: 310, expectAt: { afterDepartureMin: 10 } }, T, '240 E 310 10M'],
  ['vertical', 'ASSIGNED', { alt: 240, crossings: [{ fix: 'TARSU', alt: 100, mode: 'AT_OR_ABOVE' }] }, T, '240 100A @TARSU'],
  ['vertical', 'BLOCK', { lo: 50, hi: 70 }, T, '050B070'],
  ['vertical', 'CRUISE', { alt: 90 }, T, 'CRZ 090'],
  ['vertical', 'CLIMB_VIA', { alt: 240 }, T, 'SID 240'],
  ['vertical', 'DESCEND_VIA', {}, T, 'STAR'],
  ['vertical', 'VFR_ON_TOP', { alt: 85 }, T, 'OTP 085'],
  ['vertical', 'VFR_CLIMB_DESCENT', { alt: 100 }, T, 'VFRC 100'],
  ['vertical', 'PILOT_DISCRETION', { alt: 50 }, T, 'PD 050'],
  ['vertical', 'GLIDEPATH', { alt: null }, T, 'GP'], // 5-12-3 begin descent (ADR 0190)
  ['speed', 'NONE', {}, T, ''],
  ['speed', 'ASSIGNED', { kt: 250, mod: '+' }, T, 'S250+'],
  ['speed', 'ASSIGNED', { kt: 180, untilFinalNm: 5 }, T, 'S180 @5'],
  ['speed', 'ASSIGNED', { mach: 0.82 }, T, 'M82'],
  ['speed', 'ASSIGNED', { mach: 0.8, mod: '-' }, T, 'M80-'],
  ['lateral', 'ROUTE', {}, I, ''],
  ['lateral', 'ROUTE', { route: ['TARSU', 'CESAR'], instruction: { kind: 'direct', fix: 'TARSU' } }, I, 'DCT TARSU'],
  ['lateral', 'DIRECT', { fix: 'TARSU' }, I, 'DCT TARSU'],
  ['lateral', 'VECTORED', { heading: 270, instruction: { kind: 'heading', heading: 270, turn: 'L', alt: null } }, I, 'L270'],
  ['lateral', 'VECTORED', { heading: 5, instruction: { kind: 'heading', heading: 5, turn: null, alt: null } }, I, 'H005'],
  ['lateral', 'VECTORED', { heading: 'RH' }, I, 'RH'],
  ['lateral', 'VECTORED', { heading: null, instruction: { kind: 'cancelApproach' } }, I, ''],
  ['lateral', 'HOLDING', { hold: HOLD }, I, 'H TARSU N EFC 1510'],
  ['lateral', 'HOLDING', { hold: { ...HOLD, dir: null, legNm: 10, turns: 'L', efc: null, noDelay: true } }, I, 'H TARSU 10NM L NDE'],
  ['lateral', 'APPROACH_CLEARED', { approach: APP }, I, 'ILS 05'],
  ['lateral', 'APPROACH_CLEARED', { approach: { ...APP, type: 'TAC', start: 'HI' } }, I, 'HI TAC 05'],
  ['lateral', 'APPROACH_CLEARED', { approach: { ...APP, circling: true, maintainUntilEstablished: 30 } }, I, 'ILS 05 CIR 030'],
  ['lateral', 'APPROACH_CLEARED', { approach: APP, instruction: { kind: 'climbOut', text: 'RH 030' } }, I, 'ILS 05 CO RH 030'],
  ['lateral', 'MISSED_APPROACH', { approach: APP }, I, 'MA 05'],
  ['lateral', 'CLIMB_OUT', { approach: APP, instruction: { kind: 'climbOut', text: 'RH 030' } }, I, 'CO RH 030'],
  ['rules', 'IFR', {}, T, ''],
  ['rules', 'VFR', {}, T, 'VFR'],
  ['rules', 'SVFR', {}, T, 'SVFR'],
  ['plan', 'NONE', {}, M, ''],
  ['plan', 'FILED', {}, M, ''],
  ['plan', 'ACTIVE', {}, M, ''],
  ['plan', 'AWAITING_CANCEL', {}, M, 'IFR OPEN'],
  ['plan', 'CLOSED', {}, M, ''],
  ['plan', 'CANCELLED', {}, M, ''],
  ['plan', 'PURGED', {}, M, ''],
  ['vfrService', 'NONE', {}, M, ''],
  ['vfrService', 'FLIGHT_FOLLOWING', {}, M, 'FF'],
  ['vfrService', 'NONE', { remainOutside: true }, M, 'ROS'],
  ['vfrService', 'TOWER', {}, M, ''],
  ['dueRegard', 'WITH_ATC', {}, M, ''],
  ['dueRegard', 'DUE_REGARD', {}, M, 'DUE'],
  ['emergency', 'NORMAL', {}, M, ''],
  ['emergency', 'MINIMUM_FUEL', {}, M, 'MIN FUEL (attn)'],
  ['emergency', 'URGENCY', {}, M, 'PAN (bad)'],
  ['emergency', 'DISTRESS', {}, M, 'MAYDAY (bad)'],
  ['radarId', 'NONE', {}, M, ''],
  ['radarId', 'IDENTIFIED', { identifiedBy: 'AP' }, M, ''],
  ['radarId', 'CONTACT_LOST', {}, M, 'RADAR LOST (attn)'],
  ['radarId', 'TERMINATED', {}, M, 'X RC'],
  ['frequency', 'NONE', {}, M, ''],
  ['frequency', 'SENT', { position: 'AP', mode: 'CONTACT' }, M, '→ AP'],
  ['frequency', 'SENT', { position: 'LC', mode: 'CONTACT' }, M, ''],
  ['frequency', 'SENT', { outside: 'ADV', mode: 'CONTACT' }, M, '→ ADV'],
  ['frequency', 'ON_FREQUENCY', { position: 'LC' }, M, ''],
  ['frequency', 'LOST', {}, M, 'NO COMMS (bad)'],
  ['control', 'NONE', { holder: null }, M, 'NOBODY (attn)'],
  ['control', 'HELD', { holder: 'LC' }, M, ''],
  ['control', 'HELD', { holder: 'AP' }, M, 'AP'],
  ['control', 'TRANSFER_AGREED', { holder: 'LC', receiving: { position: 'AP' }, trigger: 'AIRBORNE' }, M, 'LC ▸ AP AIRBORNE'],
  ['control', 'TRANSFER_AGREED', { holder: 'AP', receiving: { outside: 'ANKARA' }, trigger: { atFix: 'TARSU' } }, M, 'AP ▸ ANKARA @TARSU'],
  ['pattern', 'NONE', {}, M, ''],
  ['pattern', 'INBOUND', { seq: 2 }, M, '#2'],
  ['pattern', 'IN_PATTERN', { leg: 'DOWNWIND', seq: 2, reports: ['R INITIAL'] }, M, 'DOWNWIND, #2, R INITIAL'],
  ['pattern', 'GO_AROUND', {}, M, 'GA'],
  ['pattern', 'CLOSED_TRAFFIC', {}, M, 'CL'],
  ['pattern', 'DEPARTING', {}, M, ''],
];

test('every state of every flight fact reads as it should', () => {
  const read = { [T]: (f, fact) => factText(fact, f), [I]: (f) => instructionText(f), [M]: (f) => said(f) };
  for (const [fact, state, values, where, want] of ROWS) {
    assert.equal(read[where](flight({ [fact]: [state, values] }), fact), want, `${fact} ${state} ${JSON.stringify(values)}`);
  }
});

test('the table covers every state crc-sync knows, and names no other', () => {
  const states = Object.entries(FLIGHT_FACTS).flatMap(([name, mod]) => mod.states.map(s => `${name} ${s}`)).sort();
  assert.deepEqual([...new Set(ROWS.map(([f, s]) => `${f} ${s}`))].sort(), states);
});

test('the route line: where from, the way, where to', () => {
  const filed = { departure: 'LTAG', destination: 'LTAF', route: 'DCT TARSU W5 KEMER', altitude: 'FL240', eobtMission: null };
  assert.equal(routeText(flight()), '');
  assert.equal(routeText(flight({}, { filed })), 'LTAG TARSU W5 KEMER LTAF');
  assert.equal(routeText(flight({}, { filed: { ...filed, route: 'LTAG DCT TARSU LTAF' } })), 'LTAG TARSU LTAF');
  assert.equal(routeText(flight({ clearance: ['CLEARED', { route: ['KEMER'], destination: 'LTAC' }] }, { filed })), 'LTAG KEMER LTAC');
  assert.equal(routeText(flight({ lateral: ['ROUTE', { route: ['CESAR', 'KEMER'] }], clearance: ['CLEARED', { route: ['KEMER'] }] }, { filed })), 'LTAG CESAR KEMER LTAF');
  assert.equal(routeText(flight({ lateral: ['ROUTE', { route: ['TARSU'], sid: 'TARSU1A' }] })), 'TARSU1A TARSU');
  assert.equal(routeText(flight({ lateral: ['APPROACH_CLEARED', { route: ['KEMER'], approach: APP }] }, { filed })), 'LTAG LTAF', 'it flies the approach, no route');
});

test('the value before: the last change of the fact, gone once that change was undone', () => {
  const w = wireKit();
  const cd = w.session('alice', ['CD']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', rules: 'IFR', airborne: false });
  const f = w.flightNamed('VIPER11').id;
  const before = () => previousText('vertical', w.store.world().flights[f], w.store.items(f));
  assert.equal(before(), null);
  w.ok(cd, 'flight-entry', w.entry('CD', f, '240'));
  assert.equal(before(), null, 'the first one replaces nothing');
  w.ok(cd, 'flight-entry', w.entry('CD', f, '310'));
  assert.equal(before(), '240');
  w.ok(cd, 'flight-entry', w.entry('CD', f, 'MINFUEL'));
  assert.equal(before(), '240', 'another fact\'s change leaves it');
  w.ok(cd, 'flight-undo', { hat: 'CD', subjectId: f });
  w.ok(cd, 'flight-undo', { hat: 'CD', subjectId: f });
  assert.equal(factText('vertical', w.store.world().flights[f]), '240');
  assert.equal(before(), null);
});

const req = (over) => ({ id: 'r1', subjectId: 'f1', from: 'LC', to: 'AP', state: 'OPEN', restrictions: null,
  transition: { kind: 'agree', args: { trigger: null } }, ...over });

test('requests of others and relations are quiet marks; one addressed to this hat is its button, not a mark', () => {
  const offer = req({ fact: 'control' });
  assert.equal(said(flight(), 'LC', { requests: [offer] }), '▸ AP');
  assert.equal(said(flight(), 'LC', { requests: [{ ...offer, state: 'STANDING_BY' }] }), '▸ AP SB');
  assert.equal(said(flight(), 'AP', { requests: [offer] }), '', 'the button names the holder');
  assert.equal(said(flight(), 'LC', { requests: [req({ fact: 'clearance', from: 'system', transition: { kind: 'released', args: {} } })] }), 'REL? AP');
  assert.equal(said(flight(), 'LC', { requests: [req({ relation: { kind: 'pointOut', id: 'p1' } })] }), 'PO? AP');
  const rel = (kind, state, parties, values = {}) => ({ id: 'x1', kind, state, values, parties });
  const me = { flightId: 'f1' }; const colt = { flightId: 'f2' };
  for (const [relation, want] of [
    [rel('pointOut', 'APPROVED', [{ ...me, role: 'flight' }, { positionId: 'LC', role: 'transferring' }, { positionId: 'AP', role: 'receiver' }]), 'PO AP'],
    [rel('pointOut', 'PROPOSED', [{ ...me, role: 'flight' }, { positionId: 'LC', role: 'transferring' }, { positionId: 'AP', role: 'receiver' }]), ''],
    [rel('marsa', 'RECORDED', [{ ...me, role: 'participant' }, { ...colt, role: 'participant' }]), 'MARSA COLT21'],
    [rel('visualSep', 'APPLIED', [{ ...me, role: 'flight' }, { ...colt, role: 'traffic' }], { by: 'pilot' }), 'VS COLT21'],
    [rel('follow', 'ISSUED', [{ ...me, role: 'follower' }, { ...colt, role: 'traffic' }]), 'FLW COLT21'],
    [rel('follow', 'ISSUED', [{ ...colt, role: 'follower' }, { ...me, role: 'traffic' }]), ''],
    [rel('formation', 'JOINED', [{ ...me, role: 'lead' }, { flightId: 'f9', role: 'member' }]), 'FORM'],
    [rel('airspaceEntry', 'GRANTED', [{ ...me, role: 'flight' }, { airspaceId: 'MOAE', role: 'airspace' }]), ''],
  ]) assert.equal(said(flight(), 'LC', { relations: [relation] }), want, `${relation.kind} ${relation.state}`);
});

test('a plan changed or cancelled after the strip was made', () => {
  assert.equal(said(flight({}, { planNote: 'CHANGED' })), 'PLAN CHANGED (attn)');
  assert.equal(said(flight({}, { planNote: 'CANCELLED' })), 'PLAN CXLD (attn)');
});

test('a runway end chip: ▶ when in use, how it is used and the approach; amber only for a release or a runway not open (V26-PLAN-4A)', () => {
  const end = (state, approach = null, release = 'AUTO') => ({ facts: { runwayUse: { state, values: { approach } }, releaseSwitch: { state: release } } });
  const open = { facts: { runwayStatus: { state: 'OPEN' } } };
  assert.deepEqual(runwayChip(end('NONE'), open, '05'), { text: '05', tone: '' });
  assert.deepEqual(runwayChip(end('BOTH'), open, '23'), { text: '▶23', tone: '' });
  assert.deepEqual(runwayChip(end('ARRIVALS', 'ILS'), open, '23'), { text: '▶23 ARR ILS', tone: '' });
  assert.deepEqual(runwayChip(end('BOTH', 'TAC', 'REQUIRED'), open, '23'), { text: '▶23 TAC HFR', tone: 'attn' });
  assert.deepEqual(runwayChip(end('DEPARTURES'), { facts: { runwayStatus: { state: 'CLOSED' } } }, '05'), { text: '▶05 DEP CLSD', tone: 'attn' });
});

test('the request button', () => {
  assert.deepEqual(requestButton(req({ fact: 'control', from: 'GC' })), { label: 'GC ▸', tip: 'handoff from GC' });
  assert.deepEqual(requestButton(req({ fact: 'control', from: 'GC', transition: { kind: 'agree', args: { trigger: 'CHECK_IN' } } })),
    { label: 'GC ▸', tip: 'handoff from GC, control at CHECK IN' });
  assert.deepEqual(requestButton(req({ fact: 'clearance', from: 'system', transition: { kind: 'released', args: {} } })), { label: 'REL', tip: 'release' });
  assert.deepEqual(requestButton(req({ relation: { kind: 'pointOut', id: 'p1' }, from: 'LC', transition: { kind: 'approve', args: {} } })), { label: 'PO LC', tip: 'point out from LC' });
  assert.deepEqual(requestButton(req({ relation: { kind: 'marsa', id: 'p1' }, from: 'LC', transition: { kind: 'authorise', args: {} } })), { label: 'LC ?', tip: 'request from LC' });
});

test('every word the server offers, and every word of the grammar that stands alone, has a note', () => {
  const alone = GRAMMARS.flatMap(g => g.tokens).map(t => t.slice(1, -1)).filter(t => /^(X )?[A-Z]+$/.test(t));
  assert.ok(alone.length > 40);
  for (const word of alone) assert.ok(wordNote(word), `${word} has no note`);
  for (const [word, want] of [['TO 05', 'cleared for takeoff'], ['240', 'altitude'], ['050B070', 'altitude block'], ['S250+', 'speed'], ['M82', 'Mach number'],
    ['L270', 'turn left heading'], ['#2', 'sequence number'], ['REL @1432', 'released at a time'], ['VOID 1445', 'release void time'], ['X ILS', 'cancel ILS approach'], ['X HFR', 'automatic release'], ['USE', 'runway in use'], ['ARR ILS', 'arrival runway, with the approach in use'], ['X USE', 'runway out of use'],
    ['HFR', 'releases required'], ['HFR 10M', 'held for release'], ['120A @KEMER', 'cross a fix at an altitude'], ['C LTAG', 'cleared to'], ['C REL', 'cleared and released'], ['C REL VOID 1245', 'cleared and released'], ['C HFR 10M', 'cleared, held for release'], ['R KEMER', 'report'], ['DOWNWIND', 'pattern leg'], ['SID 240', 'climb via'],
    ['E 310', 'expect altitude'], ['C VIA ', 'cleared via a route'], ['GPA 3.06', 'glidepath angle'], ['X TDZE', 'TDZE from the file']]) assert.equal(wordNote(word), want, word);
  assert.equal(wordNote('VIPER11'), '');
  for (const [word, want] of [['L', 'turn left heading'], ['H', 'fly heading'], ['H ', 'hold'], ['R ', 'report'], ['#', 'sequence number']]) assert.equal(wordNote(word, { open: true }), want, word);
  assert.equal(wordNote('KEMER', { fact: 'lateral' }), 'direct');
  assert.equal(wordNote('AP', { fact: 'frequency' }), 'contact, with the handoff');
});

test('field B: assigned, crc-sync\'s character, the reported Mode C (S4 Task 8)', () => {
  assert.equal(altFieldText('240', null, '240'), '240');
  assert.equal(altFieldText('240', 'C', '241'), '240C');
  assert.equal(altFieldText('240', '↑', '185'), '240↑185');
  assert.equal(altFieldText('240', '+', '251'), '240+251');
  assert.equal(altFieldText('240', 'XXXX', ''), '240XXXX');
  assert.equal(altFieldText('240', '↓', ''), '240XXXX', 'this scope has no Mode C of it');
  assert.deepEqual([altFieldText('', 'VFR/', '085'), altFieldText('', 'VFR/', ''), altFieldText('', null, '085')], ['VFR/085', 'VFR', '']);
});

test('the strip shows the received code beside the assigned one while they differ (S4 Task 9)', () => {
  const rec = { beacon: '0041', bindings: { track: '7' } };
  assert.equal(stripReceivedCode(rec, { ssr: { code: '4521' } }), '4521');
  assert.equal(stripReceivedCode(rec, { ssr: { code: '0041' } }), '');
  assert.equal(stripReceivedCode(rec, { ssr: null }), '', 'squawking nothing');
  assert.equal(stripReceivedCode({ beacon: null, bindings: {} }, { ssr: { code: '4521' } }), '', 'no assigned code');
  assert.equal(stripReceivedCode(rec, undefined), '', 'no bound track in the picture');
});

test('the airspace probe is an amber mark on the strip (S4 Task 17)', () => {
  const w = wireKit();
  const cd = w.session('alice', ['CD']);
  w.ok(cd, 'flight-create', { hat: 'CD', callsign: 'VIPER11', rules: 'IFR', airborne: false });
  const record = w.store.world().flights[w.flightNamed('VIPER11').id];
  const m = marks({ ...record, probe: { airspace: 'R2501', minutes: 4 } }).find(x => x.text === 'R2501 4 MIN');
  assert.deepEqual([m.text, m.tone], ['R2501 4 MIN', 'attn']);
  assert.equal(marks({ ...record, probe: null }).some(x => /MIN$/.test(x.text)), false);
});
