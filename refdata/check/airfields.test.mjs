import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readRefdata } from './load.mjs';
import { parseAirports } from '../tools/import-pydcs.mjs';

const THEATERS = Object.keys(readRefdata('theaters.json').theaters);
const files = Object.fromEntries(THEATERS.map((t) => [t, readRefdata(`airfields/${t}.json`)]));

function field(theater, dcsName) {
  const found = files[theater].airfields.find((a) => a.dcsName === dcsName);
  assert.ok(found, `${theater}: no airfield named ${dcsName}`);
  return found;
}

test('one file per theater, named after it', () => {
  for (const t of THEATERS) assert.equal(files[t].theater, t);
});

test('dcsId unique, and dcsName plus aliases unique, within a file', () => {
  for (const t of THEATERS) {
    const ids = files[t].airfields.map((a) => a.dcsId).filter((id) => id !== null);
    assert.equal(new Set(ids).size, ids.length, `${t}: duplicate dcsId`);
    const names = files[t].airfields.flatMap((a) => [a.dcsName, ...a.aliases]);
    assert.equal(new Set(names).size, names.length, `${t}: duplicate name or alias`);
  }
});

test('no two airfields in one theater share an icao', () => {
  for (const t of THEATERS) {
    const codes = files[t].airfields.map((a) => a.icao).filter((icao) => icao !== null);
    const dups = codes.filter((icao, i) => codes.indexOf(icao) !== i);
    assert.deepEqual(dups, [], `${t}: shared icao`);
  }
});

test('Krasnodar-Center has no code: URKK is Pashkovsky (SSOT-refdata-resolutions §3)', () => {
  assert.equal(field('Caucasus', 'Krasnodar-Center').icao, null);
  assert.equal(field('Caucasus', 'Krasnodar-Center').icaoKind, 'NONE');
  assert.equal(field('Caucasus', 'Krasnodar-Pashkovsky').icao, 'URKK');
});

test('icaoKind matches the code', () => {
  for (const t of THEATERS) {
    for (const a of files[t].airfields) {
      const where = `${t} ${a.dcsName}`;
      if (a.icaoKind === 'ICAO') assert.match(a.icao, /^[A-Z]{4}$/, where);
      else if (a.icaoKind === 'PSEUDO') assert.match(a.icao, /^[A-Z0-9]{4}$/, where);
      else assert.equal(a.icao, null, where);
    }
  }
});

test('Syria spot values (SSOT-refdata-resolutions)', () => {
  assert.equal(field('Syria', 'Incirlik').dcsId, 16);
  assert.equal(field('Syria', 'Incirlik').icao, 'LTAG');
  assert.ok(field('Syria', 'Incirlik').aliases.includes('Incirlik AB'));
  assert.equal(field('Syria', 'Adana Sakirpasa').dcsId, 2);
  assert.equal(field('Syria', 'Adana Sakirpasa').icao, 'LTAF');
  assert.equal(field('Syria', 'Bassel Al-Assad').dcsId, 21);
  assert.equal(field('Syria', 'Bassel Al-Assad').icao, 'OSLK');
  assert.equal(field('Syria', 'Khalkhalah').icao, 'OS69');
  assert.equal(field('Syria', 'Khalkhalah').icaoKind, 'PSEUDO');
  assert.equal(field('Syria', 'Hatay').icao, 'LTDA');
  assert.equal(field('Syria', 'Hama').icao, 'OS58');
  assert.equal(field('Syria', 'Hama').icaoKind, 'PSEUDO');
  assert.equal(field('Syria', 'Tel Nof').icao, 'LLEK');
  for (const name of ['Raqqa', 'Qamishli']) {
    assert.ok(!files.Syria.airfields.some((a) => a.dcsName === name || a.aliases.includes(name)), name);
  }
});

test('other theaters spot values (SSOT-refdata-resolutions)', () => {
  assert.equal(field('Caucasus', 'Batumi').icao, 'UGSB');
  assert.equal(field('PersianGulf', 'Sirri Island').icao, 'OIBS');
  assert.equal(field('PersianGulf', 'Abu Musa Island').icao, 'OIBA');
  assert.equal(field('PersianGulf', 'Liwa AFB').icao, 'OMLW');
  assert.equal(field('Normandy', 'Saint-Omer Wizernes').icao, 'LFQN');
  assert.equal(field('MarianaIslands', 'Tinian Intl').icao, 'PGWT');
});

test('theaters without pydcs terrain', () => {
  for (const t of ['MarianaIslandsWWII', 'Iraq']) {
    for (const a of files[t].airfields) {
      assert.equal(a.dcsId, null);
      assert.equal(a.source, 'icao.json (no pydcs terrain)');
    }
  }
});

test('the importer reads id and name from each Airport class', () => {
  const src = [
    'class Rota_Intl(Airport):',
    '    id = 1',
    '    name = "Rota Intl"',
    '    tacan = None',
    '',
    'class Saipan_Intl(Airport):',
    '    id = 2',
    '    name = "Saipan Intl"',
  ].join('\n');
  assert.deepEqual(parseAirports(src), [{ dcsId: 1, dcsName: 'Rota Intl' }, { dcsId: 2, dcsName: 'Saipan Intl' }]);
  assert.throws(() => parseAirports('class X(Airport):\n    id = 3\n'), /X: no name/);
});
