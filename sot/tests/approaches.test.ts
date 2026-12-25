// The approaches domain, item published (docs/adr/0215): one record per approach chart, sent by admin only. The airfield is
// invented.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { type ChangeResult, submitChange } from '../src/changes.ts';
import type { Db } from '../src/db/db.ts';
import { migrate } from '../src/db/migrate.ts';
import { createPgliteDb } from '../src/db/pglite.ts';
import { createApproachesDomain } from '../src/domains/approaches/domain.ts';
import { validateApproach } from '../src/domains/approaches/validate.ts';
import type { ItemDef } from '../src/domains/registry.ts';
import { INVENTED } from './helpers/invented-approach.ts';

type Tree = Record<string, unknown>;
const KEY = 'QQQQ/09/ILS';

/** INVENTED with the value at `path` (`final.0.minFt`) replaced. */
function withValue(path: string, value: unknown): Tree {
  const copy = structuredClone(INVENTED) as unknown as Tree;
  const names = path.split('.');
  const last = names.pop() ?? '';
  const holder = names.reduce<Tree>((at, name) => at[name] as Tree, copy);
  holder[last] = value;
  return copy;
}

function detail(record: Tree, key = KEY): string {
  const checked = validateApproach(key, record);
  assert.ok(!checked.ok, 'expected a refusal');
  return checked.detail;
}

test('admin puts a chart, and it is read back as sent', async () => {
  const db: Db = await createPgliteDb();
  try {
    await migrate(db);
    const domain = createApproachesDomain();
    assert.equal(domain.name, 'approaches');
    const published = domain.items['published'] as ItemDef;
    const send = (body: unknown, app = 'admin'): Promise<ChangeResult> =>
      submitChange(db, {
        domain: 'approaches',
        item: 'published',
        def: published,
        app,
        actor: { sub: null, name: 'admin' },
        body,
        hub: { publish: () => undefined },
      });
    assert.equal((await send({ op: 'put', key: KEY, record: INVENTED }, 'crc-sync')).status, 403);
    assert.equal((await send({ op: 'put', key: KEY, record: INVENTED })).status, 200);
    const answer = await published.read(db);
    assert.ok(answer.state === 'OK');
    assert.deepEqual(answer.value, [{ key: KEY, record: INVENTED }]);
    assert.equal((await send({ op: 'delete', key: 'QQQQ/27/ILS' })).status, 404);
  } finally {
    await db.close();
  }
});

test('the key is the field, the runway end and the type, with the chart letter where it has one', () => {
  for (const key of ['QQQQ/09/TAC', 'QQQQ/09L/ILS-Z', 'QQ12/36/RNAV'])
    assert.ok(validateApproach(key, INVENTED).ok, key);
  for (const key of ['QQQQ/9/TAC', 'QQQQ/09', 'QQQQ/09/PA', 'QQQQ/09/TAC-ZZ', 'qqqq/09/TAC']) {
    assert.match(detail(INVENTED, key), /key must be/, key);
  }
});

test('a chart with one procedure has a start without a name, and nothing it does not have is needed', () => {
  const one = {
    ...withValue('starts', [{ ...INVENTED.starts[1], name: null, hold: null }]),
    navaid: null,
    descent: null,
  };
  assert.ok(validateApproach('QQQQ/09/NDB', one).ok);
  assert.match(detail(one), /ILS needs its glideslope/);
});

test('a value that does not fit is named', () => {
  const refused: [string, unknown, RegExp][] = [
    ['remarks', 'x', /unknown key remarks/],
    ['course', 0, /^course/],
    ['navaid.name', 'qqt', /^navaid\.name/],
    ['starts', [], /^starts must/],
    ['starts.0.name', 'MID', /^starts\[0\]\.name/],
    ['starts.0.maxFt', 7000, /^starts\[0\]\.maxFt/],
    ['starts.0.hold.turns', 'X', /^starts\[0\]\.hold\.turns/],
    ['starts.0.hold.efc', 1, /unknown key efc/],
    ['final.1.lat', '40', /^final\[1\]\.lat/],
    ['faf', 'QQXXX', /^faf/],
    ['descent.angleDeg', 9, /^descent\.angleDeg/],
    ['missed.climbFt', 50, /^missed\.climbFt/],
    ['cycle', '2026-02-30', /^cycle/],
    ['source', 'my charts', /^source/],
  ];
  for (const [path, value, words] of refused) assert.match(detail(withValue(path, value)), words, path);
});

test('a chart whose parts do not fit together is refused', () => {
  const refused: [string, unknown, RegExp][] = [
    ['course', 267, /not near the course 267/],
    ['starts.1.name', 'HI', /HI and LO once each/],
    ['starts.1.name', null, /HI and LO once each/],
    ['starts.0.minFt', 3000, /QQHII is lower than QQLOO/],
    ['starts.0.arcNm', 10, /QQHII is 12\.0 NM from QQT, not on its arc/],
    ['navaid', null, /the arc from QQHII needs its navaid/],
    ['final.1.minFt', 4500, /QQFAF is higher than QQLOO/],
    ['final.1.lat', 40.02, /QQFAF is 1\.2 NM beside/],
    ['final.2.lon', 19.7, /QQSTP does not come after QQFAF/],
  ];
  for (const [path, value, words] of refused)
    assert.match(detail(withValue(path, value)), words, `${path} ${String(value)}`);
});
