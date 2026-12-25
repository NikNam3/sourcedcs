// tools/import-approaches.ts against the app on PGlite: it prints what a file changes, value by value, and sends it with --go
// only. The airfield is invented.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { INVENTED } from './helpers/invented-approach.ts';
import { withToolSot, type Obj } from './helpers/tool-sot.ts';

const TOOL = fileURLToPath(new URL('../tools/import-approaches.ts', import.meta.url));
const { source, cycle, ...CHART } = INVENTED;
const fileOf = (approaches: Obj, more: Obj = {}): Obj => ({ source, cycle, approaches, ...more });

test('new, same, changed: shown first, sent with --go', { timeout: 120_000 }, () =>
  withToolSot(async (sot) => {
    const send = (file: Obj, ...flags: string[]) => sot.tool(TOOL, [sot.write(file), ...flags]);
    const stored = () => sot.stored('approaches', 'published');

    const dry = await send(fileOf({ 'QQQQ/09/ILS': CHART }));
    assert.equal(dry.code, 0, dry.stderr);
    assert.match(dry.stdout, /^new {2}QQQQ\/09\/ILS\nnothing sent/);
    assert.deepEqual(await stored(), []);

    assert.match((await send(fileOf({ 'QQQQ/09/ILS': CHART }), '--go')).stdout, /sent 1 approaches/);
    assert.deepEqual(await stored(), [{ key: 'QQQQ/09/ILS', record: INVENTED }]);

    const later = await send(fileOf({ 'QQQQ/09/ILS': CHART }, { cycle: '2026-12-24' }), '--go');
    assert.match(later.stdout, /^same {2}QQQQ\/09\/ILS\nsent 0 approaches/, 'a new cycle alone changes nothing');

    const higher = await send(fileOf({ 'QQQQ/09/ILS': { ...CHART, missed: { ...CHART.missed, climbFt: 6000 } } }));
    assert.match(higher.stdout, /^changed {2}QQQQ\/09\/ILS\n {2}missed\.climbFt 5000 -> 6000\n/);

    const wrong = await send(fileOf({ 'QQQQ/09/ILS': { ...CHART, course: 267 }, 'QQQQ/27/PA': CHART }), '--go');
    assert.equal(wrong.code, 2);
    assert.match(wrong.stderr, /course 267[\s\S]*QQQQ\/27\/PA: key must be[\s\S]*nothing sent/);
  }),
);
