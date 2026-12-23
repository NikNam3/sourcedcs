// crc-sync's overlap cases (airspace-jurisdiction.test.mjs, H144), carried over on the shipped Syria areas.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { findSharedVolume } from '../src/domains/airspaces/shared-volume.ts';
import type { Point } from '../src/domains/airspaces/plane.ts';
import { airspaceKey, validateAirspace, type Jurisdiction } from '../src/domains/airspaces/validate.ts';

const shipped = JSON.parse(readFileSync(new URL('../tools/airspaces-shipped.json', import.meta.url), 'utf8')) as Record<
  string,
  unknown
>[];
const SYRIA = shipped.map((record): Jurisdiction => {
  const checked = validateAirspace(airspaceKey(String(record['theater']), String(record['airspaceId'])), record);
  assert.ok(checked.ok, checked.ok ? '' : checked.detail);
  assert.ok(checked.value.kind === 'JURISDICTION');
  return checked.value;
});
const CENTER = SYRIA.find((area) => area.airspaceId === 'SYRIA-CENTER') ?? assert.fail();
const CZ = SYRIA.find((area) => area.airspaceId === 'LTAG-CZ') ?? assert.fail();
const INCIRLIK = SYRIA.filter((area) => area !== CENTER);

const WIDE: Point[] = [
  [35, 34],
  [35, 37],
  [39, 37],
  [39, 34],
];

function box(points: Point[], extra: Partial<Jurisdiction> = {}): Jurisdiction {
  return { ...CZ, airspaceId: 'BOX', name: 'Box', excludes: [], geometry: { source: 'POLYGON', points }, ...extra };
}

test('the shipped areas share nothing: the Center excludes the other two', () => {
  assert.deepEqual(
    SYRIA.map((area) => area.airspaceId),
    ['LTAG-CZ', 'LTAG-RAPCON', 'SYRIA-CENTER'],
  );
  assert.equal(findSharedVolume(SYRIA), null);
  assert.deepEqual(findSharedVolume([...INCIRLIK, { ...CENTER, excludes: ['LTAG-CZ'] }]), [
    'LTAG-RAPCON',
    'SYRIA-CENTER',
  ]);
});

test('touching is not sharing, a sliver is', () => {
  const inRapcon = box([
    [36.8, 35.8],
    [36.8, 36],
    [37.1, 36],
    [37.1, 35.8],
  ]);
  assert.deepEqual(findSharedVolume([...INCIRLIK, inRapcon]), ['BOX', 'LTAG-RAPCON']);
  const above = (value: number) => box(WIDE, { floor: { value, unit: 'MSL' }, ceiling: { value: 400, unit: 'FL' } });
  assert.equal(findSharedVolume([...INCIRLIK, above(28000)]), null, 'FL280 is the shared boundary');
  assert.notEqual(findSharedVolume([...INCIRLIK, above(27999)]), null, 'one foot of shared band');
  const sliver = box([
    [37, 36.465],
    [37, 37],
    [37.001, 37],
    [37.001, 36.465],
  ]);
  assert.notEqual(findSharedVolume([...INCIRLIK, sliver]), null, 'a thin sliver over the rim');
  const clear = box([
    [36, 37.6],
    [36, 38],
    [37, 38],
    [37, 37.6],
  ]);
  assert.equal(findSharedVolume([...INCIRLIK, clear]), null);
});

test('an excluded area may grow: its whole volume is cut out, whatever it is', () => {
  const higher = INCIRLIK.map((area): Jurisdiction =>
    area.airspaceId === 'LTAG-CZ' ? { ...area, ceiling: { value: 9000, unit: 'MSL' } } : area,
  );
  assert.equal(findSharedVolume(higher), null);
});

test('a ceiling above ground counts as unlimited, so the area above must exclude it', () => {
  const low = box(WIDE, { airspaceId: 'LOW', ceiling: { value: 2000, unit: 'AGL' } });
  const high = box(WIDE, { airspaceId: 'HIGH', floor: { value: 5000, unit: 'MSL' }, ceiling: null });
  assert.deepEqual(findSharedVolume([low, high]), ['HIGH', 'LOW']);
  assert.equal(findSharedVolume([low, { ...high, excludes: ['LOW'] }]), null);
});

test('eighty detailed areas side by side are judged in a moment, and one that reaches over is found', () => {
  const EDGE = 30; // points a side
  const square = (row: number, col: number, wider = 0): Jurisdiction => {
    const [south, west, size] = [30 + row, 30 + col, 1 + wider];
    const along = Array.from({ length: EDGE }, (_, i) => (i * size) / EDGE);
    const points: Point[] = [
      ...along.map((d): Point => [south, west + d]),
      ...along.map((d): Point => [south + d, west + size]),
      ...along.map((d): Point => [south + size, west + size - d]),
      ...along.map((d): Point => [south + size - d, west]),
    ];
    return box(points, { airspaceId: `Q-${String(row)}${String(col)}` });
  };
  const grid = Array.from({ length: 81 }, (_, i) => square(Math.floor(i / 9), i % 9));
  const start = performance.now();
  assert.equal(findSharedVolume(grid), null);
  assert.ok(
    performance.now() - start < 15_000,
    'it was 50 s before only what two outlines have in common was looked at',
  );
  assert.deepEqual(findSharedVolume([...grid.slice(1), square(0, 0, 0.001)]), ['Q-00', 'Q-01']);
});

test('after a change only the pairs it can touch are judged: its own, and those of the areas it is cut out of', () => {
  const west = box(WIDE, { airspaceId: 'WEST', excludes: ['HOLE'] });
  const hole = (east: number) =>
    box([[36, 35], [36, east], [37, east], [37, 35]], { airspaceId: 'HOLE' }); // prettier-ignore
  const inHole = box([[36.2, 35.7], [36.2, 35.9], [36.4, 35.9], [36.4, 35.7]], { airspaceId: 'IN-HOLE', excludes: ['HOLE'] }); // prettier-ignore
  assert.equal(findSharedVolume([west, hole(36), inHole], 'HOLE'), null);
  assert.deepEqual(findSharedVolume([west, hole(35.8), inHole], 'HOLE'), ['IN-HOLE', 'WEST'], 'the hole got smaller');
  assert.deepEqual(findSharedVolume([west, hole(35.8), inHole], 'IN-HOLE'), ['IN-HOLE', 'WEST']);
  const [one, two] = ['ONE', 'TWO'].map((airspaceId) => box(WIDE, { airspaceId }));
  const far = box([[10, 10], [10, 11], [11, 11]], { airspaceId: 'FAR' }); // prettier-ignore
  assert.ok(one !== undefined && two !== undefined);
  assert.equal(findSharedVolume([one, two, far], 'FAR'), null, 'a pair that has nothing to do with it');
});
