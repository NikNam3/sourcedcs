// A file of station frequencies ({ records: { <owner>/<service>: <MHz> } }) into frequencies.all, by hand inside the sot
// container (infra/RUNBOOK.md, "Ankara's sectors"):
//   docker compose exec -e SOT_ACTOR_NAME=<name> sot node tools/import-station-frequencies.ts <file> [--go]
// It puts the records the SOT has not, as app admin, and only with --go. One it has is kept, whatever the file says: the
// controllers change frequencies, and theirs count. So it can run again after a stop at the SOT's first refusal (exit 1).
// A file it cannot read whole sends nothing (exit 2). The environment is sot-http.ts's.

import { readFileSync } from 'node:fs';

import { isObject } from '../src/domains/checks.ts';
import { describeRefusal, readConnection, readItem, sendChange, UsageError } from './sot-http.ts';

const USAGE = 'usage: node tools/import-station-frequencies.ts <file> [--go]';
const DOMAIN = 'frequencies';
const ITEM = 'all';

function readFile(path: string): [string, number][] {
  const file: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isObject(file) || !isObject(file['records'])) throw new UsageError(`${path}: no records`);
  const entries = Object.entries(file['records']);
  const wrong = entries.filter(([, mhz]) => typeof mhz !== 'number').map(([key]) => key);
  if (wrong.length > 0) throw new UsageError(`not a number: ${wrong.join(', ')}: nothing sent`);
  return entries as [string, number][];
}

async function main(argv: readonly string[]): Promise<void> {
  const [path, ...rest] = argv.filter((arg) => arg !== '--go');
  if (path === undefined || rest.length > 0) throw new UsageError(USAGE);
  const conn = readConnection(process.env);
  const records = readFile(path);
  const answer = await readItem(conn, DOMAIN, ITEM);
  if (answer['state'] !== 'OK' || !Array.isArray(answer['value'])) {
    throw new Error(`GET ${DOMAIN}/${ITEM} did not answer OK with a list`);
  }
  const rows = answer['value'] as { key: string; record: { mhz: number } }[];
  const stored = new Map(rows.map(({ key, record }) => [key, record.mhz]));
  const toPut = records.filter(([key]) => !stored.has(key));
  for (const [key, mhz] of records) {
    const held = stored.get(key);
    if (held === undefined) console.log(`put  ${key} ${String(mhz)}`);
    else if (held !== mhz) console.log(`kept  ${key} ${String(held)} (the file has ${String(mhz)})`);
  }
  console.log(`${String(toPut.length)} to put, ${String(records.length - toPut.length)} stored already`);
  if (!argv.includes('--go')) {
    console.log('nothing sent: --go sends it');
    return;
  }
  for (const [key, mhz] of toPut) {
    const sent = await sendChange(conn, DOMAIN, ITEM, { op: 'put', key, record: { mhz }, expect: 'absent' });
    if (!sent.ok) {
      console.error(`${DOMAIN}.${ITEM} ${key}: ${describeRefusal(sent)}`);
      process.exitCode = 1;
      return;
    }
  }
  console.log(`sent ${String(toPut.length)}`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
