// Drawn charts into charts.all (docs/adr/0202), from a file { theater, charts: { <name>: record } } that
// tools/aip_charts/read.py made or a trace gave. By hand inside the sot container (infra/RUNBOOK.md, "The charts"):
//   docker compose exec -e SOT_ACTOR_NAME=<name> sot node tools/import-charts.ts <file> [--go]
// It prints which charts are new, changed or the same, with their number of shapes, and sends the first two only with
// --go, as app admin. A chart the file does not name stays; tools/send.ts deletes one. Before anything is sent, a chart the
// SOT would refuse, or one that draws an airspace the SOT has as an airspace (that one is drawn already, and decides
// things), stops it (exit 2). It stops at the SOT's first refusal (exit 1); running it again sends the rest.

import { readFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';

import { isObject } from '../src/domains/checks.ts';
import { validateChart, type Chart } from '../src/domains/charts/validate.ts';
import { readRows } from './airspaces/sending.ts';
import { describeRefusal, readConnection, sendChange, UsageError } from './sot-http.ts';

const USAGE = 'usage: node tools/import-charts.ts <file> [--go]';

type Named = { key: string; record: Chart };

function readFile(path: string): { theater: string; charts: Named[] } {
  const file: unknown = JSON.parse(readFileSync(path, 'utf8'));
  if (!isObject(file) || typeof file['theater'] !== 'string' || !isObject(file['charts'])) {
    throw new UsageError(`${path}: not a charts file (theater, charts)`);
  }
  const { theater, charts } = file;
  const faults: string[] = [];
  const named = Object.entries(charts).flatMap(([name, record]): Named[] => {
    const key = `${theater}/${name}`;
    const checked = validateChart(key, isObject(record) ? record : {});
    if (!checked.ok) faults.push(`${key}: ${checked.detail}`);
    return checked.ok ? [{ key, record: checked.value }] : [];
  });
  if (faults.length > 0) throw new UsageError([...faults, 'nothing sent'].join('\n'));
  return { theater, charts: named };
}

/** `LTAG CTR`, `LTAG-CTR` and `ltag ctr` are one name. */
const plain = (name: string): string => name.toUpperCase().replace(/[^A-Z0-9]/g, '');

/** The shapes that are an airspace of the theater already, by its code or its name. */
function drawnTwice(charts: readonly Named[], airspaces: readonly Record<string, unknown>[]): string[] {
  const codes = new Map(
    airspaces.flatMap((a) =>
      [a['airspaceId'], a['name']].map((name): [string, string] => [plain(String(name)), String(a['airspaceId'])]),
    ),
  );
  return charts
    .filter(({ record }) => record.kind === 'AIRSPACE')
    .flatMap(({ key, record }) =>
      record.geojson.features.flatMap(({ properties: { name } }) => {
        const code = codes.get(plain(name ?? ''));
        return code === undefined ? [] : [`${key}: ${String(name)} is the airspace ${code}`];
      }),
    );
}

async function main(argv: readonly string[]): Promise<void> {
  const [path, ...rest] = argv;
  if (path === undefined || path.startsWith('--') || rest.some((arg) => arg !== '--go')) throw new UsageError(USAGE);
  const conn = readConnection(process.env);
  const { theater, charts } = readFile(path);
  const airspaces = (await readRows(conn, 'airspaces'))
    .map((row) => row.record)
    .filter((a) => a['theater'] === theater);
  const twice = drawnTwice(charts, airspaces);
  if (twice.length > 0) throw new UsageError([...twice, 'nothing sent: take these out of the file'].join('\n'));

  const stored = new Map((await readRows(conn, 'charts')).map((row) => [row.key, row.record]));
  const isSame = ({ key, record }: Named): boolean => isDeepStrictEqual(stored.get(key), record);
  for (const chart of charts) {
    const what = !stored.has(chart.key) ? 'new' : isSame(chart) ? 'same' : 'changed';
    console.log(`${what}  ${chart.key}  ${chart.record.kind}  ${String(chart.record.geojson.features.length)} shapes`);
  }
  if (!rest.includes('--go')) {
    console.log('nothing sent: --go sends it');
    return;
  }
  const toSend = charts.filter((chart) => !isSame(chart));
  for (const { key, record } of toSend) {
    const sent = await sendChange(conn, 'charts', 'all', { op: 'put', key, record });
    if (!sent.ok) {
      console.error(`charts.all ${key}: ${describeRefusal(sent)}`);
      process.exitCode = 1;
      return;
    }
  }
  console.log(`sent ${String(toSend.length)} charts`);
}

try {
  await main(process.argv.slice(2));
} catch (error) {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = error instanceof UsageError ? 2 : 1;
}
