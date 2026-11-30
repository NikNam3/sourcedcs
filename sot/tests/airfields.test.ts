import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';

import { type ChangeResult, submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createAirfieldsDomain } from '../src/domains/airfields/domain.ts';
import { validateAirfield } from '../src/domains/airfields/validate.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import { createTheatersDomain } from '../src/domains/theaters/domain.ts';

const ACTOR = { sub: null, name: 'admin' };
const REFDATA = fileURLToPath(new URL('../../refdata', import.meta.url));
const SYRIA = { utcOffsetHours: 3, transitionAltFt: 10000 };
const INCIRLIK = {
  theater: 'Syria',
  dcsId: 16,
  dcsName: 'Incirlik',
  aliases: ['Incirlik AB'],
  icao: 'LTAG',
  icaoKind: 'ICAO',
  source: 'icao.json',
};
const HAMA = {
  theater: 'Syria',
  dcsId: 8,
  dcsName: 'Hama',
  aliases: [],
  icao: 'OS58',
  icaoKind: 'PSEUDO',
  source: 'SSOT-refdata-resolutions §2',
};
const NO_CODE = { ...HAMA, dcsId: 30, dcsName: 'Nowhere', icao: null, icaoKind: 'NONE' };

type Defs = { theaters: ItemDef; airfields: ItemDef };

async function withDb(fn: (db: Db, defs: Defs) => Promise<void>): Promise<void> {
  const db = await createPgliteDb();
  try {
    await migrate(db);
    const theaters = createTheatersDomain().items.all;
    const airfields = createAirfieldsDomain().items.all;
    assert.ok(theaters !== undefined && airfields !== undefined);
    await fn(db, { theaters, airfields });
  } finally {
    await db.close();
  }
}

function send(db: Db, def: ItemDef, domain: string, body: unknown) {
  const hub = { publish: () => undefined };
  return submitChange(db, { domain, item: 'all', def, app: 'admin', actor: ACTOR, body, hub });
}

type Row = Record<string, unknown> & { theater: string; dcsId: number };

function putAirfield(db: Db, defs: Defs, record: Row) {
  return send(db, defs.airfields, 'airfields', { op: 'put', key: `${record.theater}/${String(record.dcsId)}`, record });
}

async function withSyria(fn: (db: Db, defs: Defs) => Promise<void>): Promise<void> {
  await withDb(async (db, defs) => {
    assert.equal((await send(db, defs.theaters, 'theaters', { op: 'put', key: 'Syria', record: SYRIA })).status, 200);
    await fn(db, defs);
  });
}

// The error of a refused change, '' when it was taken.
function errorOf(result: ChangeResult): string {
  return result.status === 200 ? '' : result.error;
}

function detail(record: unknown, key = 'Syria/16'): string {
  const checked = validateAirfield(key, record as Record<string, unknown>);
  assert.ok(!checked.ok, 'expected a refusal');
  return checked.detail;
}

test('the domain is airfields, item all, sent by admin only', () => {
  const domain = createAirfieldsDomain();
  assert.equal(domain.name, 'airfields');
  assert.deepEqual(Object.keys(domain.items), ['all']);
  assert.deepEqual([...(domain.items.all?.senders ?? [])], ['admin']);
});

test('a put of a valid record is stored and read back', () =>
  withSyria(async (db, defs) => {
    assert.equal((await putAirfield(db, defs, INCIRLIK)).status, 200);
    assert.equal((await putAirfield(db, defs, NO_CODE)).status, 200);
    const answer = await defs.airfields.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [
      { key: 'Syria/16', record: INCIRLIK },
      { key: 'Syria/30', record: NO_CODE },
    ]);
  }));

test('a key that does not match the record is 400 invalid body', () =>
  withSyria(async (db, defs) => {
    const result = await send(db, defs.airfields, 'airfields', { op: 'put', key: 'Syria/17', record: INCIRLIK });
    assert.ok(result.status === 400);
    assert.equal(errorOf(result), 'invalid body');
    assert.equal(result.detail, 'key must be <theater>/<dcsId> of the record, Syria/16');
    assert.match(detail(INCIRLIK, 'Caucasus/16'), /key must be/);
  }));

test('the record fields follow the airfields schema', () => {
  assert.equal(validateAirfield('Syria/16', INCIRLIK).ok, true);
  assert.equal(detail({ ...INCIRLIK, tacan: '21X' }), 'record has an unknown key tacan');
  assert.match(detail({ ...INCIRLIK, theater: '' }), /theater/);
  for (const dcsId of [0, -1, 1.5, '16', null]) assert.match(detail({ ...INCIRLIK, dcsId }), /dcsId/);
  assert.match(detail({ ...INCIRLIK, dcsName: '' }), /dcsName/);
  assert.match(detail({ ...INCIRLIK, aliases: 'Incirlik AB' }), /aliases/);
  assert.match(detail({ ...INCIRLIK, aliases: [''] }), /aliases/);
  assert.match(detail({ ...INCIRLIK, aliases: ['A', 'A'] }), /aliases/);
  assert.match(detail({ ...INCIRLIK, aliases: ['Incirlik'] }), /aliases/);
  assert.match(detail({ ...INCIRLIK, icaoKind: 'IATA' }), /icaoKind/);
  assert.match(detail({ ...INCIRLIK, icao: 'LT4G' }), /icao/);
  assert.match(detail({ ...INCIRLIK, icao: 'ltag' }), /icao/);
  assert.match(detail({ ...HAMA, icao: 'OS5' }), /icao/);
  assert.match(detail({ ...INCIRLIK, source: '' }), /source/);
  const noSource: Record<string, unknown> = { ...INCIRLIK };
  delete noSource.source;
  assert.match(detail(noSource), /source/);
});

test('icao is null exactly when icaoKind is NONE', () => {
  const rule = 'icao must be null exactly when icaoKind is NONE';
  assert.equal(detail({ ...INCIRLIK, icao: null }), rule);
  assert.equal(detail({ ...HAMA, icao: null }), rule);
  assert.equal(detail({ ...INCIRLIK, icaoKind: 'NONE' }), rule);
  assert.equal(validateAirfield('Syria/30', NO_CODE).ok, true);
});

test('an airfield of a theater that does not exist is 409', () =>
  withDb(async (db, defs) => {
    const result = await putAirfield(db, defs, INCIRLIK);
    assert.equal(result.status, 409);
    assert.equal(errorOf(result), 'Theater Syria not found');
  }));

test('an icao already used in the theater by an ICAO or PSEUDO row is 409', () =>
  withSyria(async (db, defs) => {
    await putAirfield(db, defs, INCIRLIK);
    await putAirfield(db, defs, HAMA);
    const twin = { ...INCIRLIK, dcsId: 40, dcsName: 'Twin', aliases: [] };
    const result = await putAirfield(db, defs, twin);
    assert.equal(result.status, 409);
    assert.equal(errorOf(result), 'ICAO LTAG is already airfield Syria/16');
    const pseudo = await putAirfield(db, defs, { ...HAMA, dcsId: 41, dcsName: 'Other' });
    assert.equal(errorOf(pseudo), 'ICAO OS58 is already airfield Syria/8');
    assert.equal((await putAirfield(db, defs, { ...NO_CODE, dcsId: 42, dcsName: 'Also none' })).status, 200);
    assert.equal((await putAirfield(db, defs, { ...INCIRLIK, source: 'changed' })).status, 200, 'its own row');
  }));

test('the same icao in another theater is allowed', () =>
  withSyria(async (db, defs) => {
    await send(db, defs.theaters, 'theaters', { op: 'put', key: 'Caucasus', record: SYRIA });
    await putAirfield(db, defs, INCIRLIK);
    assert.equal((await putAirfield(db, defs, { ...INCIRLIK, theater: 'Caucasus' })).status, 200);
  }));

test('a dcsName or alias already used in the theater is 409', () =>
  withSyria(async (db, defs) => {
    await putAirfield(db, defs, INCIRLIK);
    const byName = await putAirfield(db, defs, { ...NO_CODE, dcsName: 'Incirlik' });
    assert.equal(byName.status, 409);
    assert.equal(errorOf(byName), 'Name Incirlik is already airfield Syria/16');
    const byAlias = await putAirfield(db, defs, { ...NO_CODE, dcsName: 'Incirlik AB' });
    assert.equal(errorOf(byAlias), 'Name Incirlik AB is already airfield Syria/16');
    const aliasOnName = await putAirfield(db, defs, { ...NO_CODE, aliases: ['Incirlik'] });
    assert.equal(errorOf(aliasOnName), 'Name Incirlik is already airfield Syria/16');
    assert.equal((await putAirfield(db, defs, NO_CODE)).status, 200);
  }));

test('a theater that airfields still name cannot be deleted', () =>
  withSyria(async (db, defs) => {
    await putAirfield(db, defs, INCIRLIK);
    await putAirfield(db, defs, HAMA);
    const refused = await send(db, defs.theaters, 'theaters', { op: 'delete', key: 'Syria' });
    assert.equal(refused.status, 409);
    assert.equal(errorOf(refused), 'Theater Syria still has 2 airfields');
    assert.equal((await send(db, defs.airfields, 'airfields', { op: 'delete', key: 'Syria/16' })).status, 200);
    const one = await send(db, defs.theaters, 'theaters', { op: 'delete', key: 'Syria' });
    assert.equal(errorOf(one), 'Theater Syria still has 1 airfield');
    assert.equal((await send(db, defs.airfields, 'airfields', { op: 'delete', key: 'Syria/8' })).status, 200);
    assert.equal((await send(db, defs.theaters, 'theaters', { op: 'delete', key: 'Syria' })).status, 200);
  }));

test('deleting an airfield that is not there is 404', () =>
  withSyria(async (db, defs) => {
    const result = await send(db, defs.airfields, 'airfields', { op: 'delete', key: 'Syria/99' });
    assert.equal(result.status, 404);
    assert.equal(errorOf(result), 'Airfield not found');
  }));

// Today's refdata (read only): every theater and every airfield goes in through the domains' checks and rules.
test('every airfield in refdata/airfields passes the checks and rules', () =>
  withDb(async (db, defs) => {
    const { theaters } = JSON.parse(readFileSync(join(REFDATA, 'theaters.json'), 'utf8')) as {
      theaters: Record<string, unknown>;
    };
    for (const [key, record] of Object.entries(theaters)) {
      const result = await send(db, defs.theaters, 'theaters', { op: 'put', key, record });
      assert.equal(result.status, 200, `theater ${key}: ${JSON.stringify(result)}`);
    }
    let count = 0;
    for (const file of readdirSync(join(REFDATA, 'airfields')).sort()) {
      const doc = JSON.parse(readFileSync(join(REFDATA, 'airfields', file), 'utf8')) as {
        theater: string;
        airfields: Row[];
      };
      for (const row of doc.airfields) {
        const record = { ...row, theater: doc.theater };
        const result = await putAirfield(db, defs, record);
        assert.equal(result.status, 200, `${file} ${String(row.dcsId)}: ${JSON.stringify(result)}`);
        count += 1;
      }
    }
    const answer = await defs.airfields.read(db);
    assert.ok(answer.state === 'OK');
    assert.equal((answer.value as unknown[]).length, count);
    assert.ok(count > 100, `only ${String(count)} airfields read`);
  }));
