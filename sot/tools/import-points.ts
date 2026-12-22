// A cycle of published points into points.published (docs/adr/0192), from the file tools/airac_points/read.py made. By
// hand inside the sot container (infra/RUNBOOK.md, "The published points"):
//   docker compose exec -e SOT_ACTOR_NAME=<name> sot node tools/import-points.ts <file> [--go] [--allow-removals]
// It prints what the file adds, moves, changes and removes, and sends that only with --go: the puts, then the deletes, as
// app admin. It touches only the records of the file's source. Before anything is sent, a record the SOT would refuse, or
// a file that removes more than a fifth of the source's points without --allow-removals (a broken read, not a new cycle),
// stops it (exit 2). It stops at the SOT's first refusal (exit 1); running it again sends the rest. The environment is
// sot-http.ts's.

import { readFileSync } from 'node:fs';

import { isObject } from '../src/domains/checks.ts';
import { validatePublishedPoint, type PublishedPoint } from '../src/domains/points/validate.ts';
import { compare, type Difference, type PointsFile, type StoredPoint } from './points/compare.ts';
import { describeRefusal, readConnection, readItem, sendChange, UsageError, type Connection } from './sot-http.ts';

const USAGE = 'usage: node tools/import-points.ts <file> [--go] [--allow-removals]';
const DOMAIN = 'points';
const ITEM = 'published';
const MAX_REMOVED = 1 / 5;

type Args = { path: string; go: boolean; allowRemovals: boolean };

function parseArgs(argv: readonly string[]): Args {
  const flags = argv.filter((arg) => arg.startsWith('--'));
  const [path, ...rest] = argv.filter((arg) => !arg.startsWith('--'));
  if (path === undefined || rest.length > 0 || flags.some((flag) => flag !== '--go' && flag !== '--allow-removals')) {
    throw new UsageError(USAGE);
  }
  return { path, go: flags.includes('--go'), allowRemovals: flags.includes('--allow-removals') };
}

function readFile(path: string): PointsFile {
  const file: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isObject(file) || typeof file['source'] !== 'string' || typeof file['cycle'] !== 'string') {
    throw new UsageError(`${path}: not a points file (source, cycle, points)`);
  }
  const { source, cycle, points } = file;
  if (!isObject(points)) throw new UsageError(`${path}: not a points file (source, cycle, points)`);
  const faults: string[] = [];
  const records = new Map<string, PublishedPoint>();
  for (const [key, point] of Object.entries(points)) {
    const checked = validatePublishedPoint(key, { ...(isObject(point) ? point : {}), source, cycle });
    if (checked.ok) records.set(key, checked.value);
    else faults.push(`${key}: ${checked.detail}`);
  }
  if (faults.length > 0) throw new UsageError([...faults, 'nothing sent'].join('\n'));
  return { source, cycle, points: records };
}

async function readStored(conn: Connection): Promise<StoredPoint[]> {
  const answer = await readItem(conn, DOMAIN, ITEM);
  if (answer['state'] !== 'OK' || !Array.isArray(answer['value'])) {
    throw new Error(`GET ${DOMAIN}/${ITEM} did not answer OK with a list`);
  }
  return answer['value'] as StoredPoint[];
}

function print(file: PointsFile, { added, moved, changed, removed, heldElsewhere }: Difference): void {
  const lines = [
    ...added.map(({ key }) => `added  ${key}`),
    ...moved.map(({ key, nm, fields }) => `moved  ${[`${key} ${nm.toFixed(1)} NM`, ...fields].join(', ')}`),
    ...changed.map(({ key, fields }) => `changed  ${key} ${fields.join(', ')}`),
    ...removed.map((key) => `removed  ${key}`),
    ...heldElsewhere.map(({ key, source }) => `${key} held by ${source}`),
    `${file.source} ${file.cycle}: ` +
      `${String(added.length)} added, ${String(moved.length)} moved, ` +
      `${String(changed.length)} changed, ${String(removed.length)} removed`,
  ];
  console.log(lines.join('\n'));
}

function checkRemovals(file: PointsFile, stored: readonly StoredPoint[], removed: number): void {
  const own = stored.filter(({ record }) => record.source === file.source).length;
  if (removed <= own * MAX_REMOVED) return;
  throw new UsageError(
    `removes ${String(removed)} of ${String(own)} points of ${file.source}: nothing sent (--allow-removals sends it)`,
  );
}

/** Sends the puts, then the deletes; the number sent, or null at the first refusal, which is printed. */
async function sendDifference(conn: Connection, difference: Difference): Promise<number | null> {
  const puts = [...difference.added, ...difference.moved, ...difference.changed]
    .map(({ key, record }) => ({ op: 'put', key, record }))
    .sort((a, b) => (a.key < b.key ? -1 : 1));
  const changes = [...puts, ...difference.removed.map((key) => ({ op: 'delete', key }))];
  for (const change of changes) {
    const sent = await sendChange(conn, DOMAIN, ITEM, change);
    if (!sent.ok) {
      console.error(`${DOMAIN}.${ITEM} ${change.key}: ${describeRefusal(sent)}`);
      return null;
    }
  }
  return changes.length;
}

async function main(argv: readonly string[]): Promise<void> {
  const { path, go, allowRemovals } = parseArgs(argv);
  const conn = readConnection(process.env);
  const file = readFile(path);
  const stored = await readStored(conn);
  const difference = compare(file, stored);
  print(file, difference);
  if (!allowRemovals) checkRemovals(file, stored, difference.removed.length);
  if (!go) {
    console.log('nothing sent: --go sends it');
    return;
  }
  const sent = await sendDifference(conn, difference);
  if (sent === null) process.exitCode = 1;
  else console.log(`sent ${String(sent)} changes`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
