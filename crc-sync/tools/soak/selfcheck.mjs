#!/usr/bin/env node
// npm run soak:selfcheck: a short run with each fault (faults.mjs) must fail at that fault's detector, and the same run without a
// fault must pass. Exit 0 or 1.
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const AT_ONCE = 3;
const MINUTES = '20';
const LIMITS = JSON.stringify({ warmupMin: 5, judgedMin: 10, heapMbPerHour: 40, worldKbPerHour: 1000, slowerMs: 12 }); // still filling up: only a big fault shows
const CAUGHT_BY = { none: null, deaf: 'clients in step', misbind: 'right aircraft', forget: 'restart', leak: 'memory', slow: 'speed', throws: 'no errors' };

function run(fault, dir) {
  const out = path.join(dir, fault);
  const args = ['--expose-gc', path.join(import.meta.dirname, 'run.mjs'), '--minutes', MINUTES, '--limits', LIMITS, '--out', out, ...(fault === 'none' ? [] : ['--fault', fault])];
  return new Promise(done => execFile(process.execPath, args, (_err, _stdout, stderr) => {
    const file = path.join(out, 'report.json');
    if (!fs.existsSync(file)) { done({ fault, ok: false, says: stderr.trim().split('\n').slice(0, 3).join(' ') }); return; }
    const failed = JSON.parse(fs.readFileSync(file, 'utf8')).verdict.filter(l => l.ok === false);
    done({ fault, ok: CAUGHT_BY[fault] === null ? failed.length === 0 : failed.some(l => l.name === CAUGHT_BY[fault]), says: failed.map(l => `${l.name}: ${l.says}`).join('; ') || 'nothing failed' });
  }));
}

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'crc-soak-selfcheck-'));
const waiting = process.argv.length > 2 ? process.argv.slice(2) : Object.keys(CAUGHT_BY); // or only the faults named
let ok = true;
await Promise.all(Array.from({ length: AT_ONCE }, async () => {
  while (waiting.length) {
    const r = await run(waiting.shift(), dir);
    ok &&= r.ok;
    console.log(`${r.ok ? 'ok  ' : 'FAIL'}  ${r.fault.padEnd(8)} ${r.says}`);
  }
}));
fs.rmSync(dir, { recursive: true, force: true });
process.exit(ok ? 0 : 1);
