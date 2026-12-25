// Approach charts into approaches.published (docs/adr/0216), from a file { source, cycle, approaches: { <key>: record } } read
// off the charts by hand; the records are without source and cycle. The figures are published data: such a file stays out of
// the repository (docs/adr/0193 §6). By hand inside the sot container (infra/RUNBOOK.md, "The approaches"):
//   docker compose exec -e SOT_ACTOR_NAME=<name> sot node tools/import-approaches.ts <file> [--go]
// It prints which charts are new, changed (each value, old and new) or the same, and sends the first two only with --go, as
// app admin. One that differs in its cycle alone is the same. A chart the file does not name stays; tools/send.ts deletes one.
// A chart the SOT would refuse stops it before anything is sent (exit 2), the SOT's first refusal at once (exit 1).

import { readFileSync } from 'node:fs';

import { validateApproach } from '../src/domains/approaches/validate.ts';
import { isObject } from '../src/domains/checks.ts';
import { readRows, type Row } from './airspaces/sending.ts';
import { describeRefusal, readConnection, sendChange, UsageError } from './sot-http.ts';

const USAGE = 'usage: node tools/import-approaches.ts <file> [--go]';

function readFile(path: string): Row[] {
  const file: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isObject(file) || !isObject(file['approaches'])) {
    throw new UsageError(`${path}: not an approaches file (source, cycle, approaches)`);
  }
  const { source, cycle, approaches } = file;
  const faults: string[] = [];
  const rows = Object.entries(approaches).map(([key, chart]): Row => {
    const record = { ...(isObject(chart) ? chart : {}), source, cycle };
    const checked = validateApproach(key, record);
    if (!checked.ok) faults.push(`${key}: ${checked.detail}`);
    return { key, record };
  });
  if (faults.length > 0) throw new UsageError([...faults, 'nothing sent'].join('\n'));
  return rows;
}

/** Every value of a record by its path, `final.0.minFt`. */
function valuesOf(value: unknown, at = ''): Map<string, unknown> {
  if (typeof value !== 'object' || value === null) return new Map([[at, value]]);
  return new Map(
    Object.entries(value).flatMap(([k, inner]) => [...valuesOf(inner, at === '' ? k : `${at}.${k}`).entries()]),
  );
}

/** What differs, `final.0.minFt 4000 -> 4100`; the cycle does not count. */
function changesOf(old: Row, next: Row): string[] {
  const [from, to] = [valuesOf(old.record), valuesOf(next.record)];
  const text = (v: unknown): string => (v === undefined ? 'nothing' : JSON.stringify(v));
  return [...new Set([...from.keys(), ...to.keys()])]
    .filter((path) => path !== 'cycle' && from.get(path) !== to.get(path))
    .map((path) => `${path} ${text(from.get(path))} -> ${text(to.get(path))}`);
}

async function main(argv: readonly string[]): Promise<void> {
  const [path, ...rest] = argv;
  if (path === undefined || path.startsWith('--') || rest.some((arg) => arg !== '--go')) throw new UsageError(USAGE);
  const conn = readConnection(process.env);
  const charts = readFile(path);
  const stored = new Map((await readRows(conn, 'approaches', 'published')).map((row) => [row.key, row]));
  const toSend = charts.filter((chart) => {
    const old = stored.get(chart.key);
    const changes = old === undefined ? [] : changesOf(old, chart);
    const what = old === undefined ? 'new' : changes.length > 0 ? 'changed' : 'same';
    console.log([`${what}  ${chart.key}`, ...changes.map((change) => `  ${change}`)].join('\n'));
    return what !== 'same';
  });
  if (!rest.includes('--go')) {
    console.log('nothing sent: --go sends it');
    return;
  }
  for (const { key, record } of toSend) {
    const sent = await sendChange(conn, 'approaches', 'published', { op: 'put', key, record });
    if (!sent.ok) {
      console.error(`approaches.published ${key}: ${describeRefusal(sent)}`);
      process.exitCode = 1;
      return;
    }
  }
  console.log(`sent ${String(toSend.length)} approaches`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
