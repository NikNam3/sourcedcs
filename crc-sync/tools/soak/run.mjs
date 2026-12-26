#!/usr/bin/env node
// npm run soak -- [--minutes 240] [--seed 1] [--flights 12] [--realtime] [--fault <name>] [--out <directory>]
//   [--limits '{"warmupMin":5}']   verdict.mjs LIMITS, key by key
// Exit 0 passed, 1 failed, 2 the soak itself broke. What it does: README.md beside this file.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { soak, DEFAULTS } from './soak.mjs';
import { LIMITS, passed, verdict } from './verdict.mjs';

const { values } = parseArgs({ options: {
  minutes: { type: 'string' }, seed: { type: 'string' }, flights: { type: 'string' }, realtime: { type: 'boolean' }, fault: { type: 'string' }, limits: { type: 'string' }, out: { type: 'string' },
} });
const number = (key) => {
  const n = Number(values[key] ?? DEFAULTS[key]);
  if (!Number.isInteger(n) || n < 1) throw new Error(`--${key} is a whole number from 1`);
  return n;
};

try {
  if (!globalThis.gc) throw new Error('start it with npm run soak: memory is measured after a collection (node --expose-gc)');
  const options = { minutes: number('minutes'), seed: number('seed'), flights: number('flights'), realtime: values.realtime ?? false, fault: values.fault ?? null };
  const result = await soak(options, (line) => console.log(line));
  const lines = verdict(result, { ...LIMITS, ...JSON.parse(values.limits ?? '{}') });
  const mark = { true: 'ok  ', false: 'FAIL', null: '-   ' };
  console.log(`\n${options.minutes} minutes in ${Math.round(result.realS)} s, seed ${options.seed}`);
  for (const l of lines) console.log(`${mark[l.ok]}  ${l.name.padEnd(16)} ${l.says}`);
  const out = path.resolve(values.out ?? path.join(import.meta.dirname, 'out', `${new Date().toISOString().replace(/[:.]/g, '-')}-seed${options.seed}-${options.minutes}m`));
  fs.mkdirSync(out, { recursive: true });
  fs.writeFileSync(path.join(out, 'report.json'), JSON.stringify({ passed: passed(lines), verdict: lines, ...result }, null, 1));
  console.log(`\n${path.join(out, 'report.json')}`);
  process.exit(passed(lines) ? 0 : 1);
} catch (err) {
  console.error(err);
  process.exit(2);
}
