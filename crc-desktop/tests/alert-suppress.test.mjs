/* A controller's suppress of one alert (any kind; first CA and MCI) (crc-sync's docs/adr/0145, H173 VQ-A): which of this controller's
   Positions a click suppresses or restores at, when an alert counts as suppressed, and what the ATC block shows then
   (no flash, no forced block, a grey steady CA). Ids here are test data only (ADR 0132). */

import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

import { alertSuppressTargets, alertRestoreTargets } from '../app/public/js/panels/efsp/alert-suppress.js';
import { isAlertSuppressed } from '../app/public/js/panels/efsp/alerts-state.js';
import { atcRelation } from '../app/public/js/atc-relation.js';
import * as A from '../app/public/js/atc-scope.js';

test('suppress targets: the acting Positions the alert is shown at and not yet suppressed at', () => {
  const c = { id: '1|2', shownAt: ['P1', 'P2'], suppressedAt: ['P2'] };
  assert.deepEqual(alertSuppressTargets(c, ['P1', 'P2', 'P3']), ['P1']);
  assert.deepEqual(alertSuppressTargets(c, ['P3']), [], 'a Position it is not shown at suppresses nothing');
  assert.deepEqual(alertSuppressTargets({ id: 'x' }, ['P1']), [], 'no shownAt: nothing to suppress');
  assert.deepEqual(alertRestoreTargets(c, ['P1', 'P2']), ['P2']);
  assert.deepEqual(alertRestoreTargets(c, ['P1']), []);
});

test('suppressed: only when every Position of this controller it is shown at suppressed it', () => {
  assert.equal(isAlertSuppressed({ shownAt: ['P1'], suppressedAt: ['P1'] }), true);
  assert.equal(isAlertSuppressed({ shownAt: ['P1', 'P2'], suppressedAt: ['P1'] }), false, 'still live at P2');
  assert.equal(isAlertSuppressed({ shownAt: ['P1'] }), false);
  assert.equal(isAlertSuppressed(null), false);
});

test('ATC block: a suppressed CA is not drawn and no longer forces the full block; another live one still flashes', () => {
  A._resetAtcScopeForTest();
  const t = {
    id: '7', domain: 'AIR', onGround: false, scheme: 'ATC', sources: ['PRIMARY', 'SSR'],
    label: { callsign: 'VIPER11', source: 'FLIGHT_DATA', tag: null, trackNumber: 'TN00007' },
    type: 'F16', ssr: { code: '4521', ident: false, emergency: null },
    altitude: { ft: 12000, ref: 'QNH', source: 'MODE_C' }, dl: null, iffOverride: null,
  };
  const other = { id: 'f1', facts: { control: { state: 'HELD', values: { holder: 'P9', receiving: null } } } };
  const rel = atcRelation(other, {}, new Set(['P1']), () => null); // someone else's track: a PDB unless forced
  const env = (alerts) => ({ palette: A.ATC_PALETTES.MAP, now: 1000, alerts, coast: false });
  const live = A.atcView(t, rel, env([{ id: '7|9', kind: 'CA' }]));
  assert.ok(live.line0.find(s => s.text === 'CA').blink, 'a live CA flashes');
  assert.equal(live.kind, 'FDB', 'a live CA forces the full block');
  const off = A.atcView(t, rel, env([{ id: '7|9', kind: 'CA', suppressed: true }]));
  assert.deepEqual(off.line0, [], '5-14-6 c.1: suppress the display');
  assert.equal(off.kind, 'PDB');
  const mixed = A.atcView(t, rel, env([{ id: '7|9', kind: 'CA', suppressed: true }, { id: '7|8', kind: 'CA' }]));
  assert.ok(mixed.line0.find(s => s.text === 'CA').blink);
});

test('the track panel lists every alert of the track, any kind, each with SUPPRESS, or RESTORE where it is suppressed', async () => {
  const { trackAlertLines } = await import('../app/public/js/panels/track-panel.js');
  const lines = trackAlertLines('7', [
    { id: '7|9', kind: 'CA', a: '7', b: '9', aCallsign: 'VIPER11', bCallsign: 'COLT21', tracks: ['7', '9'], timeToCpaSec: 75, minNm: 1.2, vertFt: 400, shownAt: ['P1'] },
    { id: 'LA:7', kind: 'LA', tracks: ['7'], shownAt: ['P1'], suppressedAt: ['P1'] },
  ], ['P1']);
  assert.deepEqual(lines.map(l => [l.alert.id, l.action]), [['7|9', 'SUPPRESS'], ['LA:7', 'RESTORE']]);
  assert.match(lines[0].text, /COLT21/);
  assert.match(lines[1].text, /^Low Altitude/);
  assert.deepEqual(trackAlertLines('7', [{ id: 'LA:7', kind: 'LA', tracks: ['7'], shownAt: ['P2'] }], ['P1']).map(l => l.action), [null], 'not shown at a Position I act at: no command');
});

test('one click on the track acknowledges everything that flashes on it at once; the next click opens the block', () => {
  A._resetAtcScopeForTest();
  const t = { id: '7', domain: 'AIR', sources: ['PRIMARY', 'SSR'], label: { callsign: 'VIPER11', source: 'FLIGHT_DATA', trackNumber: 'TN7' }, ssr: { code: '7700', emergency: 'GENERAL' } };
  const other = { id: 'f1', facts: { control: { state: 'HELD', values: { holder: 'P9', receiving: null } } } };
  const rel = atcRelation(other, {}, new Set(['P1']), () => null);
  assert.equal(A.atcApplyClick(t, rel, 1, { alerts: ['7|9', 'LA:7'], flightMark: 'MF' }), 'ACK_ALERT');
  const v = A.atcView(t, rel, { palette: A.ATC_PALETTES.MAP, now: 2, alerts: [{ id: '7|9', kind: 'CA' }, { id: 'LA:7', kind: 'LA' }], flightMark: 'MF' });
  assert.deepEqual(v.line0.map(x => [x.text, x.blink]), [['EM', false], ['CA', false], ['LA', false], ['MF', false]]);
  assert.equal(A.atcApplyClick(t, rel, 3, { alerts: ['7|9', 'LA:7'], flightMark: 'MF' }), 'EXPAND');
});
