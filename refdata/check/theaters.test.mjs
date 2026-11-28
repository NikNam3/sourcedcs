import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRefdata } from './load.mjs';

const { theaters } = readRefdata('theaters.json');

// The theaters of tools/miztoyaml/projection.py's _TM.
const WITH_TM = ['PersianGulf', 'Falklands', 'Caucasus', 'MarianaIslands', 'Nevada', 'Normandy', 'Syria',
  'TheChannel', 'Kola', 'GermanyCW', 'SinaiMap'];

test('every DCS theater is listed', () => {
  for (const name of ['Caucasus', 'Nevada', 'Normandy', 'PersianGulf', 'TheChannel', 'Syria', 'MarianaIslands',
    'MarianaIslandsWWII', 'Falklands', 'SinaiMap', 'Kola', 'Afghanistan', 'Iraq', 'GermanyCW']) {
    assert.ok(theaters[name], name);
  }
});

test('UTC offsets', () => {
  assert.equal(theaters.Normandy.utcOffsetHours, 0);
  assert.equal(theaters.Syria.utcOffsetHours, 3);
  assert.equal(theaters.Afghanistan.utcOffsetHours, 4.5);
});

test('Syria TM constants', () => {
  assert.deepEqual(theaters.Syria.tm, { lon0: 39, fe: 282801.0, fn: -3879866.0, k0: 0.9996 });
});

test('TM constants exactly where projection.py has them', () => {
  for (const name of WITH_TM) assert.ok(theaters[name].tm, name);
  for (const name of ['Afghanistan', 'Iraq', 'MarianaIslandsWWII']) assert.equal(theaters[name].tm, undefined, name);
});
