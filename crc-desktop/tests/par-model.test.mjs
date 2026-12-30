/* The PAR panel's model (panels/par/par-model.js; crc-sync docs/adr/0190; decisions H115, H116, H141; ADR 0123, 0139):
 * the old panel's cases on the par-picture frame. The DOM is the Playwright spec's. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as M from '../app/public/js/panels/par/par-model.js';

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} != ${b}`);
const value = (key, v, word) => ({ key, word, clearWord: `X ${word}`, value: v, default: v, set: false });
const approach = (over = {}) => ({
  id: 'LTAG/05', field: 'LTAG', inUse: null, courseTrueDeg: 52.7, courseMagneticDeg: 48,
  values: [value('tdzeFt', 238, 'TDZE'), value('tchFt', 50, 'TCH'), value('dhFt', 200, 'DH'), value('gpaDeg', 3, 'GPA')],
  daFt: 438, sensor: { elevation: 'OK', azimuth: 'OK', reason: null }, flights: [], others: [], ...over,
});
const plot = (over) => ({ rangeNm: 3.36, heightFt: 1135, elevDeg: 3.04, elevDevDeg: -0.02, elevDevFt: -6, azDeg: -0.15, azDevFt: -55, gsKt: 142, vsFpm: -770, ...over });
const flight = (flightId, p, over = {}) => ({ flightId, positionId: 'P', plot: p, plotAgeMs: 0, trail: [], headings: {}, ...over });

test('the settings\' first values: tolerances H116 / H141, no glidepath angle of the client\'s own (the server\'s, ADR 0190)', () => {
  assert.deepEqual(M.PAR_DEFAULTS, { tolElHighDeg: 1, tolElLowDeg: 0.5, tolAzDeg: 1 });
  for (const gone of ['PAR_VALUE_LIMITS', 'parseParValue', 'glidepathWarningText', 'PAR_TERMINALS', 'createTrailFilter']) assert.equal(gone in M, false, gone);
});

test('the values in force come from the frame, by key', () => {
  assert.deepEqual(M.valuesOf(approach()), { tdzeFt: 238, tchFt: 50, dhFt: 200, gpaDeg: 3 });
  assert.deepEqual(M.valuesOf(null), { tdzeFt: null, tchFt: null, dhFt: null, gpaDeg: null });
});

test('the approach shown: the pick while the frame has it, else the frame\'s first (the server\'s order)', () => {
  const list = [approach(), approach({ id: 'LTAG/23' })];
  assert.equal(M.shownApproach(list, 'LTAG/23').id, 'LTAG/23');
  assert.equal(M.shownApproach(list, 'LTAN/05').id, 'LTAG/05');
  assert.equal(M.shownApproach([], 'x'), null);
});

test('with two fields and no pick the approach stays on the flight being worked; without one it goes to a flight, else stays at its field', () => {
  const at = (id, flights = []) => approach({ id, field: id.split('/')[0], flights });
  const [f1, f2] = [flight('f1', plot()), flight('f2', plot())];
  assert.equal(M.shownApproach([at('LTAG/05', [f1]), at('LTAN/19', [f2]), at('LTAG/23')], null, 'LTAN/19').id, 'LTAN/19', 'an arrival at the other field');
  assert.equal(M.shownApproach([at('LTAG/05', [f1]), at('LTAN/19')], null, 'LTAN/19').id, 'LTAG/05', 'landed: the one that has a flight');
  assert.equal(M.shownApproach([at('LTAG/05'), at('LTAN/01'), at('LTAN/19')], null, 'LTAN/19').id, 'LTAN/01', 'no flight: its field, the end in use first');
  assert.equal(M.shownApproach([at('LTAG/05')], null, 'LTAN/19').id, 'LTAG/05', 'signed off there');
  assert.equal(M.shownApproach([at('LTAG/05', [f1]), at('LTAN/19')], 'LTAN/19', 'LTAG/05').id, 'LTAN/19', 'the pick stands');
});

test('the flight shown: the selected strip when worked, else the pick, else the one nearest touchdown', () => {
  const a = approach({ flights: [flight('a', { rangeNm: 6 }), flight('b', { rangeNm: 2 }), flight('c', null)] });
  assert.equal(M.shownFlight(a).flightId, 'b');
  assert.equal(M.shownFlight(a, { pick: 'a' }).flightId, 'a');
  assert.equal(M.shownFlight(a, { pick: 'a', selected: 'c' }).flightId, 'c');
  assert.equal(M.shownFlight(a, { pick: 'gone', selected: 'other' }).flightId, 'b');
  assert.equal(M.shownFlight(approach()), null);
});

test('DA: the glidepath reaches it at (DH - TCH) / tan(GPA)', () => {
  near(M.rangeAtDaNm({ dhFt: 200, tchFt: 50, gpaDeg: 3 }), 150 / (6076.12 * Math.tan(3 * Math.PI / 180)));
  assert.equal(M.rangeAtDaNm({ dhFt: null, tchFt: 50, gpaDeg: 3 }), 0);
});

test('red outside a tolerance above DA; nothing coloured below DA (H116); the lower safe limit 0.5° (ADR 0123)', () => {
  const rDaNm = M.rangeAtDaNm({ dhFt: 200, tchFt: 50, gpaDeg: 3 });
  assert.deepEqual(M.severity(plot(), { rDaNm }), { el: '', az: '' });
  assert.deepEqual(M.severity(plot({ elevDevDeg: 1.2 }), { rDaNm }), { el: 'danger', az: '' });
  assert.deepEqual(M.severity(plot({ elevDevDeg: -0.7 }), { rDaNm }), { el: 'danger', az: '' });
  assert.equal(M.severity(plot({ elevDevDeg: -0.5 }), { rDaNm }).el, '', 'on the line is inside');
  assert.deepEqual(M.severity(plot({ azDeg: -1.3 }), { rDaNm }), { el: '', az: 'danger' });
  assert.deepEqual(M.severity(plot({ rangeNm: rDaNm * 0.9, elevDevDeg: -2, azDeg: 3 }), { rDaNm }), { el: '', az: '' }, 'below DA');
  assert.deepEqual(M.severity(plot({ elevDevDeg: null, azDeg: null }), { rDaNm }), { el: '', az: '' }, 'an INOP axis is never red');
});

test('no plot: amber at 3 s of plot age, or 3 s with none at all; never under a double INOP', () => {
  const ok = { elevation: 'OK', azimuth: 'OK' };
  const f = flight('a', plot(), { plotAgeMs: 500 });
  assert.deepEqual(M.noPlotState(f, ok, { receivedAtMs: 1000, nowMs: 3000 }), { amber: false, seconds: null });
  assert.deepEqual(M.noPlotState(f, ok, { receivedAtMs: 1000, nowMs: 3500 }), { amber: true, seconds: 3 });
  const none = flight('a', null, { plotAgeMs: null });
  assert.equal(M.noPlotState(none, ok, { nowMs: 2000, firstSeenMs: 0 }).amber, false);
  assert.deepEqual(M.noPlotState(none, ok, { nowMs: 3000, firstSeenMs: 0 }), { amber: true, seconds: null });
  assert.equal(M.noPlotState(none, { elevation: 'INOP', azimuth: 'INOP' }, { nowMs: 9000, firstSeenMs: 0 }).amber, false);
});

test('the wheel zooms range and height together: the glidepath keeps its slope on the screen (ADR 0215)', () => {
  const v = { ...M.DEFAULT_VIEW };
  assert.deepEqual(v, { rMax: 10, hMax: 3500, azMaxDeg: 2 });
  for (const [scope, shift] of [['el', false], ['az', false], ['el', true]]) {
    let n = v;
    for (const delta of [100, 100, -100, 100]) {
      n = M.zoomView(n, scope, shift, delta);
      near(n.hMax / n.rMax, 350);
    }
    near(n.rMax, 10 * M.ZOOM_STEP ** 2);
    assert.equal(n.azMaxDeg, 2);
  }
  let out = v, near0 = v;
  for (let i = 0; i < 60; i++) { out = M.zoomView(out, 'el', false, 100); near0 = M.zoomView(near0, 'el', false, -100); }
  assert.deepEqual([out.rMax, out.hMax, near0.rMax, near0.hMax], [40, 14000, 0.5, 175]);
});

test('Shift+wheel on the azimuth scope zooms its angle only, clamped', () => {
  let n = { ...M.DEFAULT_VIEW };
  for (let i = 0; i < 60; i++) n = M.zoomView(n, 'az', true, 100);
  assert.deepEqual(n, { rMax: 10, hMax: 3500, azMaxDeg: M.LIMITS.azMaxDeg });
});

test('nothing zooms by itself, and there is no setting for it', () => {
  for (const gone of ['autoscaleView', 'zoomPausesAutoscale', 'AUTOSCALE_FLOOR_NM', 'PHI']) assert.equal(gone in M, false, gone);
});

test('trail dots: one per 0.2 NM, each staying where it is while new plots come and old ones go', () => {
  const plots = Array.from({ length: 60 }, (_, i) => ({ rangeNm: 6 - i * 0.039 }));
  const at = (from) => M.trailDots(plots.slice(from, from + 40)).map(p => p.rangeNm);
  const [a, b] = [at(0), at(1)];
  assert.ok(a.length >= 7, String(a.length));
  for (let i = 1; i < a.length; i++) assert.ok(Math.abs(a[i - 1] - a[i] - 0.2) < 0.04);
  assert.deepEqual(b.filter(r => a.includes(r)), a.filter(r => b.includes(r)));
  assert.ok(a.filter(r => !b.includes(r)).length <= 1, 'only the oldest may go');
  assert.deepEqual(M.trailDots(undefined), []);
});

test('headings (ADR 0139): needed and current, magnetic, the offset the short way round; no wind: no needed heading', () => {
  const h = M.headingsModel({ headings: { needed: 47, current: 52, windFromMagnetic: 137, windKt: 20 } });
  assert.deepEqual([h.needed, h.current, h.wind, h.offDeg], ['047', '052', '137/20', 5]);
  assert.equal(M.headingsModel({ headings: { needed: 358, current: 3 } }).offDeg, 5);
  const none = M.headingsModel({ headings: { needed: null, current: 52 } });
  assert.equal(none.needed, '');
  assert.equal(none.offDeg, null);
});

test('readout: what the scopes do not show (ADR 0215); INOP blanks ALT, which is TDZE + height', () => {
  const a = approach();
  const ro = M.readoutModel({ flight: flight('a', plot()), approach: a, record: { callsign: 'VIPER21', type: 'F16', beacon: '4621' } });
  assert.deepEqual([ro.callsign, ro.gs, ro.vs, ro.alt], ['VIPER21', '142 kt', '−770', '1,373 ft']);
  for (const gone of ['range', 'el', 'az']) assert.equal(gone in ro, false, gone);
  const inop = M.readoutModel({ flight: flight('a', plot({ heightFt: null, elevDevFt: null, elevDevDeg: null })),
    approach: approach({ sensor: { elevation: 'INOP', azimuth: 'OK', reason: 'NO_TDZE' } }) });
  assert.deepEqual([inop.elInop, inop.alt, inop.inopReason], [true, '—', 'no touchdown zone elevation']);
  assert.equal(M.readoutModel({ flight: flight('a', plot()), approach: a, noPlot: { amber: true, seconds: 4 } }).noPlot, 'NO PLOT 4 s');
});

test('azimuth axis labels are degrees, the course 0°; a plot past the edge is drawn at it', () => {
  assert.equal(M.azAxisLabel(0), '0°');
  assert.equal(M.azAxisLabel(-0.5), '0.5°L');
  assert.equal(M.azAxisLabel(1), '1°R');
  assert.equal(M.clampTo(3.1, -2, 2), 2);
});
