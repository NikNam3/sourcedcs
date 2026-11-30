// Today's refdata/ files as the records the import sends (DES-SSOT-P05 §5.3), in the order it sends them: theaters;
// airfields (each theater's file, by file name, with `theater` added); weapons codes, dcs-names, all; units (each SAM
// system in file order, `priority` its index times 10, which leaves room to reorder, key SAM/<shortName>). Reads the
// files only; never writes.

import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export type ReferenceRecord = { domain: string; item: string; key: string; record: Record<string, unknown> };

/** The items the import fills, in its order. */
export const REFERENCE_ITEMS: readonly (readonly [string, string])[] = [
  ['theaters', 'all'],
  ['airfields', 'all'],
  ['weapons', 'codes'],
  ['weapons', 'dcs-names'],
  ['weapons', 'all'],
  ['units', 'all'],
];

type Json = Record<string, unknown>;

function readJson(path: string): Json {
  const parsed: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`${path} is not an object`);
  }
  return parsed as Json;
}

function objectAt(file: Json, field: string, path: string): Record<string, Json> {
  const value = file[field];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error(`${path}: ${field} is not an object`);
  }
  return value as Record<string, Json>;
}

function arrayAt(file: Json, field: string, path: string): Json[] {
  const value = file[field];
  if (!Array.isArray(value)) throw new Error(`${path}: ${field} is not an array`);
  return value as Json[];
}

function theaters(dir: string): ReferenceRecord[] {
  const path = join(dir, 'theaters.json');
  return Object.entries(objectAt(readJson(path), 'theaters', path)).map(([key, record]) => ({
    domain: 'theaters',
    item: 'all',
    key,
    record,
  }));
}

function airfields(dir: string): ReferenceRecord[] {
  const folder = join(dir, 'airfields');
  const files = readdirSync(folder)
    .filter((name) => name.endsWith('.json'))
    .sort();
  return files.flatMap((name) => {
    const path = join(folder, name);
    const file = readJson(path);
    const theater = file['theater'];
    if (typeof theater !== 'string') throw new Error(`${path}: theater is not a string`);
    return arrayAt(file, 'airfields', path).map((airfield) => ({
      domain: 'airfields',
      item: 'all',
      key: `${theater}/${String(airfield['dcsId'])}`,
      record: { theater, ...airfield },
    }));
  });
}

function weapons(dir: string): ReferenceRecord[] {
  const codesPath = join(dir, 'weapons', 'short-codes.json');
  const shortCodes = readJson(codesPath);
  const namesPath = join(dir, 'weapons', 'clsid-names.json');
  const names = readJson(namesPath)['names'];
  if (typeof names !== 'object' || names === null || Array.isArray(names)) {
    throw new Error(`${namesPath}: names is not an object`);
  }
  const of = (item: string, map: Record<string, Json>): ReferenceRecord[] =>
    Object.entries(map).map(([key, record]) => ({ domain: 'weapons', item, key, record }));
  return [
    ...of('codes', objectAt(shortCodes, 'codes', codesPath)),
    ...of('dcs-names', objectAt(shortCodes, 'byDcsName', codesPath)),
    ...Object.entries(names as Record<string, unknown>).map(([key, name]) => ({
      domain: 'weapons',
      item: 'all',
      key,
      record: { name },
    })),
  ];
}

function units(dir: string): ReferenceRecord[] {
  const path = join(dir, 'sam-systems.json');
  return arrayAt(readJson(path), 'systems', path).map((system, index) => ({
    domain: 'units',
    item: 'all',
    key: `SAM/${String(system['shortName'])}`,
    record: { kind: 'SAM', ...system, priority: index * 10 },
  }));
}

export function readReferenceRecords(dir: string): ReferenceRecord[] {
  return [...theaters(dir), ...airfields(dir), ...weapons(dir), ...units(dir)];
}
