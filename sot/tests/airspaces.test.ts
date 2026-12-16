import assert from 'node:assert/strict';
import { test } from 'node:test';

import { refused, withAirspaces } from './helpers/airspace-harness.ts';
import { CZ, MOAE, RAPCON, VR1 } from './helpers/airspace-records.ts';

test('an airspace is stored with what the SOT adds, versioned, and deleted', () =>
  withAirspaces(async ({ put, remove, read }) => {
    assert.deepEqual(await put(MOAE, 'absent'), { status: 200, seq: 1, result: { version: 1 } });
    const stored = { ...MOAE, origin: { from: 'HAND', id: null }, handSet: [] };
    assert.deepEqual(await read(), [{ key: 'Syria/MOAE', record: stored, version: 1 }]);
    assert.equal((await put({ ...MOAE, name: 'East' }, { version: 1 })).status, 200);
    const stale = { status: 409, error: 'Changed meanwhile' };
    assert.deepEqual(refused(await put(MOAE, { version: 1 })), stale);
    assert.deepEqual(refused(await remove('MOAE', { version: 1 })), stale);
    assert.deepEqual(refused(await put(MOAE, 'absent')), { status: 409, error: 'Airspace already exists' });
    assert.equal((await remove('MOAE', { version: 2 })).status, 200);
    assert.deepEqual(await read(), []);
    assert.deepEqual(refused(await remove('MOAE')), { status: 404, error: 'Airspace not found' });
  }));

test('the website and the admin send airspaces, crc-sync does not', () =>
  withAirspaces(async ({ airspaces }) => {
    const body = { op: 'put', key: 'Syria/MOAE', record: MOAE };
    assert.equal((await airspaces(body, 'crc-sync')).status, 403);
    assert.equal((await airspaces(body, 'admin')).status, 200);
  }));

test('an airspace needs its theater, and the theater stays while it has one', () =>
  withAirspaces(async ({ put, remove, theaters }) => {
    assert.deepEqual(refused(await put({ ...MOAE, theater: 'Nevada' })), {
      status: 409,
      error: 'Theater Nevada not found',
    });
    await put(MOAE);
    assert.deepEqual(refused(await theaters({ op: 'delete', key: 'Syria' })), {
      status: 409,
      error: 'Theater Syria still has 1 airspace',
    });
    await remove('MOAE');
    assert.equal((await theaters({ op: 'delete', key: 'Syria' })).status, 200);
  }));

test('a name is used once in a theater, whatever its case', () =>
  withAirspaces(async ({ put }) => {
    await put(MOAE);
    const west = { ...MOAE, airspaceId: 'MOAW', name: 'moa EAST' };
    assert.deepEqual(refused(await put(west)), { status: 409, error: 'Name moa EAST is already airspace MOAE' });
    assert.equal((await put({ ...west, theater: 'Caucasus' })).status, 200);
    assert.equal((await put(MOAE)).status, 200, 'its own name');
  }));

test('an airspace keeps its kind', () =>
  withAirspaces(async ({ put }) => {
    await put(MOAE);
    assert.deepEqual(refused(await put({ ...VR1, airspaceId: 'MOAE' })), {
      status: 409,
      error: 'MOAE is an AREA: delete it and make a new airspace to change its kind',
    });
  }));

test('excludes names control areas that exist, and an excluded one stays', () =>
  withAirspaces(async ({ put, remove }) => {
    assert.deepEqual(refused(await put(RAPCON)), {
      status: 409,
      error: 'excludes: LTAG-CZ is not a JURISDICTION area',
    });
    await put(MOAE);
    assert.deepEqual(refused(await put({ ...RAPCON, excludes: ['MOAE'] })), {
      status: 409,
      error: 'excludes: MOAE is not a JURISDICTION area',
    });
    await put(CZ);
    assert.equal((await put(RAPCON)).status, 200);
    assert.deepEqual(refused(await remove('LTAG-CZ')), { status: 409, error: 'LTAG-RAPCON excludes LTAG-CZ' });
    await remove('LTAG-RAPCON');
    assert.equal((await remove('LTAG-CZ')).status, 200);
  }));

test('two control areas never share volume, on a new one or on a change', () =>
  withAirspaces(async ({ put }) => {
    await put(CZ);
    const shared = { status: 409, error: 'LTAG-CZ and LTAG-RAPCON share airspace' };
    assert.deepEqual(refused(await put({ ...RAPCON, excludes: [] })), shared);
    const above = { ...RAPCON, excludes: [], floor: { value: 3000, unit: 'MSL' } as const };
    assert.equal((await put(above)).status, 200);
    assert.deepEqual(refused(await put({ ...above, floor: { value: 2000, unit: 'MSL' } })), shared);
    assert.equal((await put({ ...MOAE, geometry: CZ.geometry })).status, 200, 'an AREA may lie anywhere');
    assert.equal((await put({ ...RAPCON, theater: 'Caucasus', excludes: [] })).status, 200, 'another theater');
  }));
