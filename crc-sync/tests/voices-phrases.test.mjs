// What a simulated pilot says (docs/adr/0196): the words of 7110.65 and the AIM, from the strip's facts.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { readbackOf, checkInOf } = require('../src/voices/phrases.js');
const W = require('../src/voices/words.js');
const { loadVoiceSettings } = require('../src/voices/settings.js');
const { readShipped } = require('../src/tuning-file.js');
const { ROLES } = require('../src/facility/roles.js');

const SETTINGS = loadVoiceSettings({ env: process.env });
const vertical = (alt, state = 'ASSIGNED', o = {}) => ({ state, values: { alt, lo: null, hi: null, crossings: [], expectAlt: null, expectAt: null, ...o } });
const lateral = (state = 'ROUTE', o = {}) => ({ state, values: { route: ['KEMER', 'UL609', 'MUT'], instruction: null, sid: null, heading: null, fix: null, hold: null, approach: null, ...o } });
const speed = (o) => (o ? { state: 'ASSIGNED', values: { kt: null, mach: null, mod: null, ...o } } : { state: 'NONE', values: {} });
const frequency = (state = 'NONE', o = {}) => ({ state, values: { position: null, outside: null, mode: null, at: null, ...o } });
const clearance = (o = {}) => ({ state: 'CLEARED', values: { asFiled: false, route: null, limit: null, code: null, ...o } });
const FACTS = { vertical: vertical(350), lateral: lateral(), speed: speed(), frequency: frequency(), clearance: clearance() };
const heading = (h, turn) => lateral('VECTORED', { heading: h, instruction: { kind: 'heading', heading: h, turn, alt: null } });

const ctx = { transitionAltFt: 10_000, altFt: 35_000, unable: [], inbound: null, roleOf: () => 'CTR', leavingFix: null, callsign: 'TURKISH SIX FOUR THREE', nameOf: (p) => `${p} CENTER`, mhzOf: () => 120.3,
  placeName: (name) => (name === 'LTAG' ? 'INCIRLIK' : W.spokenName(name)) };
/** The readback without the identification at its end. */
const said = (now, before = {}, o = {}) => {
  const was = Object.fromEntries(Object.keys(now).map(f => [f, Object.hasOwn(before, f) ? before[f] : FACTS[f]]));
  const { text, wordless } = readbackOf(was, { ...FACTS, ...now }, { ...ctx, ...o });
  if (text !== null) assert.match(text, /, turkish six four three\.$/);
  return wordless.length ? { wordless } : text && text.replace(', turkish six four three.', '').toLowerCase();
};

test('a taxi clearance to a parking place', () => {
  const taxi = (over) => ({ state: 'TAXIING', values: { taxiRoute: ['B', 'A'], holdShort: [], crossing: [], held: false, stand: '71', ...over } });
  assert.equal(said({ surface: taxi() }, { surface: { state: 'LANDED', values: {} } }), 'taxi via bravo, alfa, parking seven one');
  assert.equal(said({ surface: taxi() }, { surface: taxi({ stand: '68' }) }), 'parking seven one', 'only another place');
});

test('altitudes: 4-5-7, 2-4-17', () => {
  assert.equal(said({ vertical: vertical(370) }), 'climb and maintain flight level three seven zero, leaving flight level three five zero');
  assert.equal(said({ vertical: vertical(90) }), 'descend and maintain niner thousand, leaving flight level three five zero');
  assert.equal(said({ vertical: vertical(179) }, {}, { transitionAltFt: 18_000 }), 'descend and maintain one seven thousand niner hundred, leaving flight level three five zero');
  assert.equal(said({ vertical: vertical(100) }), 'descend and maintain flight level one zero zero, leaving flight level three five zero');
  assert.equal(said({ vertical: vertical(350) }, { vertical: null }), 'maintain flight level three five zero');
  assert.equal(said({ vertical: vertical(null, 'BLOCK', { lo: 350, hi: 370 }) }), 'maintain block flight level three five zero through flight level three seven zero');
  assert.equal(said({ vertical: vertical(240, 'PILOT_DISCRETION') }), "descend at pilot's discretion, maintain flight level two four zero, leaving flight level three five zero");
  assert.equal(said({ vertical: vertical(350, 'ASSIGNED', { crossings: [{ fix: 'KEMER', alt: 330, mode: 'AT_OR_BELOW' }] }) }), 'cross kemer at or below flight level three three zero');
  assert.equal(said({ vertical: vertical(350, 'ASSIGNED', { expectAlt: 390, expectAt: { atFix: 'KEMER' } }) }), 'expect flight level three niner zero at kemer');
});

test('leaving: only the altitude it was assigned and is at, AIM 5-3-3 a 1', () => {
  assert.equal(said({ vertical: vertical(240) }, {}, { altFt: 28_000 }), 'descend and maintain flight level two four zero', 'on its way already');
  assert.equal(said({ vertical: vertical(240) }, {}, { altFt: null }), 'maintain flight level two four zero');
  assert.equal(said({ vertical: vertical(240) }, { vertical: vertical(null, 'BLOCK', { lo: 330, hi: 370 }) }), 'descend and maintain flight level two four zero', 'no one altitude was assigned');
});

test('a crossing comes before the altitude, 4-5-7 d', () => {
  const crossings = [{ fix: 'KEMER', alt: 200, mode: 'AT_OR_ABOVE' }];
  assert.equal(said({ vertical: vertical(60, 'ASSIGNED', { crossings }) }),
    'cross kemer at or above flight level two zero zero, descend and maintain six thousand, leaving flight level three five zero');
});

test('an expected altitude taken back: nothing to read back', () => {
  assert.equal(said({ vertical: vertical(350) }, { vertical: vertical(350, 'ASSIGNED', { expectAlt: 390 }) }), null);
});

test('cleared as filed again takes a limit away, and is read back', () => {
  assert.equal(said({ clearance: clearance({ asFiled: true }) }, { clearance: clearance({ asFiled: true, limit: 'KEMER' }) }), 'cleared as filed');
  assert.equal(said({ clearance: clearance({ asFiled: true, code: '4512' }) }, { clearance: clearance({ asFiled: true }) }), 'squawk four five one two');
});

test('a new route and a new limit are one clearance, 4-2-1', () => {
  const route = lateral('ROUTE', { route: ['KEMER', 'MUT', 'LTAG'] });
  const now = { clearance: clearance({ asFiled: true, limit: 'KEMER' }), lateral: route };
  assert.equal(said(now, { clearance: clearance({ asFiled: true }), lateral: lateral() }), 'cleared to kemer via kemer, mike uniform tango, incirlik');
  assert.equal(said({ clearance: now.clearance }, { clearance: clearance({ asFiled: true }) }), 'cleared to kemer');
});

test('an airfield on the way has its name everywhere: in a crossing and in a hold too', () => {
  const crossings = [{ fix: 'LTAG', mode: 'AT', alt: 120 }];
  assert.equal(said({ vertical: vertical(null, 'ASSIGNED', { crossings }) }), 'cross incirlik at flight level one two zero');
  const hold = { fix: 'LTAG', dir: null, legNm: null, legMin: null, turns: 'R', efc: null, noDelay: true };
  assert.equal(said({ lateral: lateral('HOLDING', { hold, instruction: { kind: 'hold' } }) }), 'hold at incirlik, no delay expected');
});

test('an airport by its name, 4-2-1', () => {
  assert.equal(said({ clearance: clearance({ asFiled: true, limit: 'LTAG' }) }), 'cleared to incirlik as filed');
  assert.equal(said({ lateral: lateral('DIRECT', { instruction: { kind: 'direct', fix: 'LTAG' } }) }), 'cleared direct incirlik');
  assert.deepEqual(['Beirut-Rafic Hariri', 'H4', 'Deir ez-Zor', "Tha'lah"].map(W.spokenPlace), ['BEIRUT RAFIC HARIRI', 'HOTEL FOUR', 'DEIR EZ ZOR', "THA'LAH"]);
});

test('route, headings, holds: 4-2-1, 4-4-6, 5-6-2, 4-6-1, 4-6-4', () => {
  assert.equal(said({ lateral: lateral() }, { lateral: null }), 'cleared via kemer, uniform lima six zero niner, mike uniform tango');
  assert.equal(said({ lateral: lateral(), clearance: clearance({ route: ['KEMER'], limit: 'OUTER' }) }, { lateral: null }), 'cleared to outer via kemer');
  assert.equal(said({ lateral: lateral('ROUTE', { route: ['KEMER'], instruction: { kind: 'direct', fix: 'KEMER' } }) }), 'cleared direct kemer');
  assert.equal(said({ lateral: heading(5, 'L') }), 'turn left heading zero zero five');
  assert.equal(said({ lateral: heading(360, null) }), 'fly heading three six zero');
  assert.equal(said({ lateral: lateral() }, { lateral: heading(5, 'L') }), 'resume own navigation');
  const hold = { fix: 'KEMER', dir: 'W', legNm: 7, legMin: null, turns: 'L', efc: Date.UTC(2026, 11, 16, 19, 20), noDelay: false, via: null };
  assert.equal(said({ lateral: lateral('HOLDING', { hold, instruction: { kind: 'hold' } }) }), 'hold west at kemer, seven mile leg, left turns, expect further clearance one niner two zero');
  assert.equal(said({ lateral: lateral('HOLDING', { hold: { ...hold, legNm: null, dir: null, turns: 'R', efc: null, noDelay: true }, instruction: { kind: 'hold' } }) }), 'hold at kemer, no delay expected');
});

test('speeds: 5-7-2, 5-7-4', () => {
  assert.equal(said({ speed: speed({ kt: 250, mod: '+' }) }), 'maintain two five zero knots or greater');
  assert.equal(said({ speed: speed({ kt: 250, mod: '-' }) }), 'do not exceed two five zero knots');
  assert.equal(said({ speed: speed({ mach: 0.8 }) }), 'maintain mach point eight zero');
  assert.equal(said({ speed: speed() }, { speed: speed({ kt: 250 }) }), 'resume normal speed');
  assert.equal(said({ speed: speed(), vertical: vertical(230, 'CLIMB_VIA') }, { speed: speed({ kt: 250 }) }), 'climb via sid except maintain flight level two three zero, leaving flight level three five zero', 'the clearance cancels the speed itself (5-7-1 e)');
});

test('frequency changes: 2-1-17', () => {
  const sent = { position: 'BEIRUT', mode: 'CONTACT' };
  assert.equal(said({ frequency: frequency('SENT', sent) }), 'contact beirut center, one two zero point three');
  assert.equal(said({ frequency: frequency('SENT', { ...sent, at: { atFix: 'KEMER' } }) }), 'contact beirut center, one two zero point three at kemer');
  assert.equal(said({ frequency: frequency('ON_FREQUENCY', { ...sent, mode: 'MONITOR' }) }), 'monitor beirut center, one two zero point three');
  assert.equal(said({ frequency: frequency('ON_FREQUENCY', sent) }, { frequency: frequency('SENT', sent) }), null, 'only confirmed');
  assert.equal(said({ frequency: frequency('SENT', { outside: 'ADVISORY', mode: 'CONTACT' }) }), 'change to advisory frequency approved', '4-8-8');
  assert.equal(said({ frequency: frequency('SENT', { ...sent, mode: 'STAYS' }) }), null, 'the pilot keeps the frequency and is told nothing');
});

test('several instructions are one call; nothing changed is none; no words is named, never made up', () => {
  assert.equal(said({ lateral: heading(90, 'R'), vertical: vertical(370), speed: speed({ kt: 280 }), clearance: clearance({ code: '4512' }) }),
    'turn right heading zero niner zero, climb and maintain flight level three seven zero, leaving flight level three five zero, maintain two eight zero knots, squawk four five one two');
  assert.equal(said({ vertical: vertical(350) }), null);
  assert.deepEqual(said({ vertical: vertical(null, 'DESCEND_VIA') }), { wordless: ['vertical DESCEND_VIA'] });
  assert.deepEqual(said({ lateral: lateral('APPROACH_CLEARED', { instruction: { kind: 'climbOut' } }) }), { wordless: ['lateral climbOut'] });
});

const approach = (o = {}, kind = 'approach', state = 'APPROACH_CLEARED') => lateral(state, { instruction: { kind },
  approach: kind === 'cancelApproach' ? null : { type: 'TAC', start: 'LO', runwayEnd: 'LTAG/23', maintainUntilEstablished: null, ...o } });
const surface = (state = 'AIRBORNE', o = {}) => ({ state, values: { runwayEnd: null, continue: false, ...o } });
const pattern = (state = 'INBOUND', seq = null) => ({ state, values: { leg: null, seq, reports: [] } });

test('approaches: 4-8-1', () => {
  assert.equal(said({ lateral: approach() }), 'cleared low tacan runway two three approach');
  assert.equal(said({ lateral: approach({ type: 'ILS', start: null, runwayEnd: 'LTAG/05', maintainUntilEstablished: 30 }) }),
    `cleared i l s runway zero five approach, maintain three thousand until established`);
  assert.equal(said({ lateral: approach({ type: 'LOC', start: null, runwayEnd: 'XXXX/18L' }) }), 'cleared localizer runway one eight left approach');
  assert.equal(said({ lateral: approach({}, 'cancelApproach', 'VECTORED') }), 'cancel approach clearance');
  assert.equal(said({ lateral: approach({}, 'missed', 'MISSED_APPROACH') }), 'missed approach');
});

test('landing: 3-10-5, 3-8-1; going around: 3-8-1', () => {
  const was = { surface: surface(), pattern: pattern() };
  assert.equal(said({ surface: surface('CLEARED_TO_LAND', { runwayEnd: 'LTAG/23' }) }, was), 'runway two three, cleared to land');
  assert.equal(said({ surface: surface('AIRBORNE', { runwayEnd: 'LTAG/23', continue: true }) }, was), 'continue, runway two three');
  assert.equal(said({ pattern: pattern('INBOUND', 2) }, was), 'number two');
  const around = { pattern: pattern('GO_AROUND'), surface: surface(), lateral: approach({}, 'missed', 'MISSED_APPROACH') };
  assert.equal(said(around, { ...was, surface: surface('CLEARED_TO_LAND', { runwayEnd: 'LTAG/23' }) }), 'going around', 'once, with all that follows from it');
  assert.equal(said({ ...around, lateral: heading(40, 'R'), vertical: vertical(30) }, was, { altFt: 900 }), 'going around, turn right heading zero four zero, climb and maintain three thousand');
});

test('the first call: AIM 5-3-1 b 2', () => {
  const call = (alt, altFt) => checkInOf('MID', { ...FACTS, vertical: vertical(alt) }, { ...ctx, altFt });
  assert.equal(call(350, 35_040), 'Mid center, turkish six four three, flight level three five zero.', 'the altitude alone: nobody says "level" (human)');
  assert.equal(call(370, 35_640), 'Mid center, turkish six four three, leaving flight level three five six, climbing to flight level three seven zero.');
  assert.equal(call(90, 35_000), 'Mid center, turkish six four three, leaving flight level three five zero, descending to niner thousand.');
  assert.equal(call(350, null), null);
});

test('names and numbers: 2-4-16 to 2-4-20, 2-5-1, 2-5-2', () => {
  const sign = (callsign, wake = 'M') => W.spokenCallsign({ callsign, aircraft: { wake } }, SETTINGS.telephony);
  assert.equal(sign('THY643'), 'TURKISH SIX FOUR THREE');
  assert.equal(sign('RCH342', 'H'), 'REACH THREE FOUR TWO HEAVY');
  assert.equal(sign('UAE12K', 'J'), 'EMIRATES ONE TWO KILO SUPER');
  assert.equal(sign('QQQ9'), 'QUEBEC QUEBEC QUEBEC NINER');
  assert.deepEqual([369, 135.275, 121.5, 132.85, 120.05].map(W.spokenFrequency), ['THREE SIX NINER POINT ZERO', 'ONE THREE FIVE POINT TWO SEVEN',
    'ONE TWO ONE POINT FIVE', 'ONE THREE TWO POINT EIGHT FIVE', 'ONE TWO ZERO POINT ZERO FIVE']);
  assert.equal(W.spokenPosition({ facilityId: 'TELAVIV', role: ROLES.CTR }, SETTINGS.facilities), 'TEL AVIV CENTER');
  assert.equal(W.spokenPosition({ facilityId: 'BEIRUT', role: ROLES.CTR }, SETTINGS.facilities), 'BEIRUT CENTER');
  assert.equal(W.asSentence('K L M ONE'), 'K L M one.');
});

test('every callsign the traffic can have has a name', () => {
  const { airlines, militaryCallsigns } = readShipped('traffic.json');
  assert.deepEqual([...airlines, ...militaryCallsigns].filter(p => !SETTINGS.telephony[p]), []);
});

test('an approach clearance given with the way to it is read back with it, not again once that was read back (4-8-1)', () => {
  const direct = (fix) => lateral('DIRECT', { fix, instruction: { kind: 'direct', fix } });
  const cleared = (joins, before) => said({ lateral: approach({ type: 'ILS', start: null, runwayEnd: 'LTAG/05', joins }) }, { lateral: before });
  assert.equal(cleared({ fix: 'JAKUP' }, direct('OSLUP')), 'cleared direct jakup, cleared i l s runway zero five approach');
  assert.equal(cleared({ fix: 'JAKUP' }, direct('JAKUP')), 'cleared i l s runway zero five approach');
  assert.equal(cleared({ heading: 30 }, direct('OSLUP')), 'fly heading zero three zero, cleared i l s runway zero five approach');
  assert.equal(cleared({ heading: 30 }, heading(30, null)), 'cleared i l s runway zero five approach');
  assert.equal(cleared(null, direct('OSLUP')), 'cleared i l s runway zero five approach');
});

test('resume normal speed on an approach is read back; a speed the approach clearance itself ended is not named (5-7-1)', () => {
  const [on, fast] = [approach(), speed({ kt: 220, mod: '+' })];
  assert.equal(said({ speed: speed(), lateral: on }, { speed: fast, lateral: on }), 'resume normal speed');
  assert.equal(said({ speed: speed(), lateral: on }, { speed: fast }), 'cleared low tacan runway two three approach');
  const via = vertical(null, 'CLIMB_VIA');
  assert.equal(said({ speed: speed(), vertical: via }, { speed: fast, vertical: via }), 'resume normal speed');
});

test('a speed or an altitude the aircraft cannot fly: unable, with the limit (AIM 4-4-12, P/CG UNABLE)', () => {
  const limited = (o) => ({ speed: null, altitude: null, ...o });
  const max = limited({ speed: { limitKt: 330, limitMach: null, isMax: true } });
  assert.equal(said({ speed: speed({ kt: 350, mod: '+' }) }, { speed: speed() }, { limited: max }), 'unable three five zero knots, maximum speed three three zero knots');
  const min = limited({ speed: { limitKt: 150, limitMach: null, isMax: false } });
  assert.equal(said({ speed: speed({ kt: 120 }) }, { speed: speed() }, { limited: min }), 'unable one two zero knots, minimum speed one five zero knots');
  const low = limited({ altitude: { floorFt: 1210 } });
  assert.equal(said({ vertical: vertical(1) }, { vertical: vertical(80) }, { limited: low, altFt: 8000 }), 'unable one hundred, minimum altitude one thousand three hundred');
});

test('the first call after landing: where it is and to ground control what it wants (AIM 4-2-3), no altitude though the strip still has one', () => {
  const said = (role, isOff) => checkInOf('X', { ...FACTS, vertical: vertical(50) }, { ...ctx, altFt: 200, roleOf: () => role, landed: { end: 'LTAG/05', isOff } });
  assert.match(said(ROLES.GC, true), /, clear of runway zero five, taxi to parking\.$/i);
  assert.match(said(ROLES.GC, false), /, on runway zero five, taxi to parking\.$/i);
  assert.match(said(ROLES.LC, true), /, clear of runway zero five\.$/i);
  assert.doesNotMatch(said(ROLES.GC, true), /climbing|leaving/i);
});

test('a speed until a mile of the final (5-7-2)', () => {
  assert.equal(said({ speed: speed({ kt: 180, untilFinalNm: 5 }) }, { speed: speed() }), 'maintain one eight zero knots until five mile final');
  assert.equal(said({ speed: speed({ kt: 250, mod: '+', untilFinalNm: 10 }) }, { speed: speed() }), 'maintain two five zero knots or greater until one zero mile final');
});
