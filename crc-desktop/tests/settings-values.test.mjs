/* What the settings store and read (docs/adr/0211): the old keys taken over once, a typed latitude, the level bar, a moved bullseye. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { migrateSettings } from '../app/public/js/settings-migrate.js';
import { SCALE_OF_SIZE, SWITCHES, MAP_TYPES } from '../app/public/js/maps/map-types.js';
import { axisText, typedAxis } from '../app/public/js/position-text.js';
import { levelPercent } from '../app/public/js/radio/input-level.js';
import { isMoved, moveBullseye, useMissionBullseye } from '../app/public/js/bullseye-override.js';
import { getBullseye, setMissionData } from '../app/public/js/picture.js';

test('settings saved before: their values are taken over and the old keys go; what is new already stays', () => {
  const now = migrateSettings({ scale: 1.2, trailLength: 10, shipsEnabled: true, showDatalinkLocks: false, conflictAlertPaths: false, extCenterlineNm: 20, lightMode: true, blackWhite: true,
    navDeclutter: true, colFriendly: '#123456', colRemarks: '#abcdef', radio: { x: 1 } });
  assert.deepEqual(now, {
    mapCENTERsize: 4, mapAPPROACHsize: 4, mapGROUNDsize: 4, mapTACTICALsize: 4, mapTACTICALhistory: 5, mapTACTICALships: true, mapTACTICALlocks: false,
    mapCENTERconflict: false, mapAPPROACHconflict: false, mapTACTICALconflict: false, mapAPPROACHfinal: 15, theme: 'WHITE', colRemarks: '#abcdef', radio: { x: 1 },
  });
  assert.deepEqual(migrateSettings(now), now);
  assert.equal(migrateSettings({ lightMode: false, blackWhite: true }).theme, 'BLACK');
  assert.equal(migrateSettings({ trailLength: 4, trailEnabled: false }).mapTACTICALhistory, 0);
  assert.deepEqual(migrateSettings({}), {});
});

test('every key it writes is a setting of that type, at one of its values', () => {
  const now = migrateSettings({ scale: 9, trailLength: 25, shipsEnabled: true, showDatalinkLocks: true, drawingsEnabled: true, showElevation: true, conflictAlertPaths: true, extCenterlineNm: 90 });
  for (const [key, value] of Object.entries(now)) {
    const [, type, name] = key.match(/^map([A-Z]+)([a-z]+)$/);
    assert.ok(name in MAP_TYPES[type].defaults && SWITCHES.find(s => s.key === name).values.includes(value), `${key} ${value}`);
  }
  assert.equal(SCALE_OF_SIZE.length, SWITCHES.find(s => s.key === 'size').values.length);
});

test('a latitude or longitude reads as on a chart and is typed so, or in degrees', () => {
  assert.deepEqual([axisText('lat', 36.96667), axisText('lon', 35.4267), axisText('lat', -0.5), axisText('lon', null), axisText('lat', 36.99999)], ['N36 58.0', 'E035 25.6', 'S00 30.0', '', 'N37 00.0']);
  assert.deepEqual(['N36 58.0', 's36 30', '36.5', '-36.5', "N36° 30'"].map(t => typedAxis('lat', t)?.toFixed(4)), ['36.9667', '-36.5000', '36.5000', '-36.5000', '36.5000']);
  assert.deepEqual(['E036', 'N36 60', 'N91', '', 'N36.5 30', 'abc'].map(t => typedAxis('lat', t)), [null, null, null, null, null, null]);
});

test('the level bar goes from -60 dB to full', () => {
  assert.deepEqual([0, 0.001, 0.0316, 1, 2].map(levelPercent), [0, 0, 50, 100, 100]);
});

test('a bullseye is moved by one value or both, and goes back to the mission\'s', () => {
  setMissionData({ bullseye: { blue: { lat: 36, lon: 35 }, red: null } });
  assert.equal(isMoved('blue'), false);
  moveBullseye('blue', { lat: 37 });
  assert.deepEqual([getBullseye().blue, isMoved('blue')], [{ lat: 37, lon: 35 }, true]);
  useMissionBullseye('blue');
  assert.deepEqual([getBullseye().blue, isMoved('blue')], [{ lat: 36, lon: 35 }, false]);
  moveBullseye('red', { lat: 34 });
  assert.equal(getBullseye().red, null, 'half a position is none');
  moveBullseye('red', { lon: 36 });
  assert.equal(isMoved('red'), false, 'the first half was not kept');
});
