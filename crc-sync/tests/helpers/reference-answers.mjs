// The SOT's theaters and airfields answers (docs/wip/DES-SSOT-P05.md §5.4), built from a file in the refdata shape: by
// default the checkout's refdata/, which the one-shot import sends to the SOT. crc-sync's src/ never reads these files;
// the tests do, so the shipped values stay pinned.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { theaterTable } = require('../../src/theaters.js');

export const REFDATA = path.join(import.meta.dirname, '../../../refdata');

/** `theaters/all` as the SOT answers it: one record per theater, keyed by name. */
export function theatersAnswer(file = path.join(REFDATA, 'theaters.json')) {
  const { theaters } = JSON.parse(fs.readFileSync(file, 'utf8'));
  return { state: 'OK', asOf: 'test', value: Object.entries(theaters).map(([key, record]) => ({ key, record })) };
}

/** `airfields/all` for the named theaters (default: every refdata/airfields/<Theater>.json). */
export function airfieldsAnswer(theaterNames) {
  const dir = path.join(REFDATA, 'airfields');
  const names = theaterNames || fs.readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  const value = [];
  for (const theater of names) {
    for (const a of JSON.parse(fs.readFileSync(path.join(dir, `${theater}.json`), 'utf8')).airfields) {
      value.push({ key: `${theater}/${a.dcsId}`, record: { theater, ...a } });
    }
  }
  return { state: 'OK', asOf: 'test', value };
}

/** The theater table (src/theaters.js) a file in the refdata shape gives. */
export function loadTheatersFile(file) {
  return theaterTable(theatersAnswer(file));
}
