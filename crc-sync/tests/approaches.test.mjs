// The approaches crc-sync knows (docs/adr/0216): the SOT's approaches.published, each checked against its runway end. Invented.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { inventedField } from './helpers/invented-approach.mjs';

const require = createRequire(import.meta.url);
const { createApproaches } = require('../src/approaches/approaches.js');
const { procedureFrom, onLine } = require('../src/flight/approach-procedure.js');

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise((r) => setImmediate(r)); };
const FIELD = inventedField();
const END = 'QQQQ/23';

/** The reader over an SOT that answers `records`, and what it logged. `say(records)` is a new answer. */
async function reader(records, listed = ['ILS', 'TAC']) {
  const warned = [];
  let cue = () => {};
  let now = records;
  const approaches = createApproaches({ log: { warn: (message, about) => warned.push(about) },
    directory: { endGeometry: (end) => (end === END ? FIELD.geometry : null), approachesOf: () => listed } });
  const answer = () => (now ? { state: 'OK', asOf: 'test', value: Object.entries(now).map(([key, record]) => ({ key, record })) } : { state: 'NONE', reason: 'UNREACHABLE' });
  approaches.start({ get: async () => answer(), subscribe: (topics, on) => { cue = on.onChange; on.onState(); return { close() {} }; } });
  await settle();
  return { approaches, warned, say: async (next) => { now = next; cue(); await settle(); } };
}

test('no answer: no procedure', async () => {
  const { approaches } = await reader(null);
  assert.equal(approaches.procedureOf('ILS', END), null);
  const without = createApproaches({ directory: {}, log: {} });
  without.start(null);
  assert.equal(without.procedureOf('ILS', END), null);
});

test('a chart gives its procedure; an ILS chart the localizer\'s too', async () => {
  const { approaches, warned, say } = await reader({ 'QQQQ/23/ILS': FIELD.chart });
  const [ils, loc] = ['ILS', 'LOC'].map(type => approaches.procedureOf(type, END));
  assert.deepEqual([ils.hasGlideslope, loc.hasGlideslope, approaches.procedureOf('TAC', END), warned], [true, false, null, []]);
  assert.ok(Math.abs(ils.courseTrue - 233) < 0.05 && Math.abs(ils.fafNm - 6) < 0.01 && Math.abs(ils.missedNm - 0.8) < 0.01);
  assert.ok(Math.abs(ils.starts[1].hold.outboundTrue - 53) < 0.6, 'the hold is magnetic on the chart, flown true');
  await say({});
  assert.equal(approaches.procedureOf('ILS', END), null);
});

test('a chart that does not lead to its runway end, or is not in the facility file, is named and not used', async () => {
  const { warned, approaches } = await reader({ 'QQQQ/05/TAC': FIELD.chart, 'QQQQ/23/NDB': FIELD.chart, 'QQQQ/23/TAC': inventedField({ courseTrue: 270 }).chart });
  assert.deepEqual(warned.map(w => w.approach), ['QQQQ/05/TAC', 'QQQQ/23/NDB', 'QQQQ/23/TAC']);
  assert.match(warned[0].problem, /no facility file/);
  assert.match(warned[1].problem, /lists no NDB/);
  assert.match(warned[2].problem, /37 degrees off the runway/);
  assert.equal(approaches.procedureOf('TAC', END), null);
  const beside = inventedField({ at: { lat: 37.02, lon: 35.4 } }).chart;
  assert.match(procedureFrom(beside, FIELD.geometry, { end: END, type: 'TAC' }).problem, /NM beside the runway/);
});

test('a lettered chart is taken while it is the only one', async () => {
  const { approaches, say } = await reader({ 'QQQQ/23/TAC-Z': FIELD.chart });
  assert.equal(approaches.procedureOf('TAC', END).type, 'TAC');
  await say({ 'QQQQ/23/TAC-Z': FIELD.chart, 'QQQQ/23/TAC-Y': FIELD.chart });
  assert.equal(approaches.procedureOf('TAC', END), null, 'which one, nobody said');
});

test('beside a line: right is right of the way flown', () => {
  const at = { lat: 40, lon: 20 };
  const { alongNm, rightNm } = onLine({ lat: 40 - 1 / 60, lon: 20 - 0.1 }, at, 90);
  assert.ok(Math.abs(rightNm - 1) < 0.01 && Math.abs(alongNm - 4.6) < 0.05, `${alongNm} ${rightNm}`);
});
