/* The AIRSPACE panel over the real server's frames (panels/airspace/): which change a field sends, and what a row does while a
   controller types in it. The kit's clock is 1842 mission time. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { freshGraph } from './helpers/fresh-graph.mjs';
import { airspaceFrames, as, booked, LOW, HIGH } from './helpers/airspace-frames.mjs';

const { makeElement, descendants } = createRequire(import.meta.url)('./helpers/dom-stub.js');
const wire = (x) => JSON.parse(JSON.stringify(x));
const turns = async () => { for (let i = 0; i < 20; i += 1) await Promise.resolve(); await new Promise(r => { setImmediate(r); }); };

async function panel({ hats = ['OPS'], ...d } = {}) {
  const g = freshGraph();
  const host = makeElement('div');
  document.createElement = makeElement;
  document.activeElement = null;
  const body = document.body = makeElement('body');
  const onDocument = { click: [], keydown: [] };
  document.addEventListener = (type, fn) => { onDocument[type]?.push(fn); };
  const ws = await g.import('panels/efsp/efsp-ws.js');
  const { dispatchEfspMessage } = await g.import('panels/efsp/efsp-message-registry.js');
  await g.import('panels/airspace/airspace-messages.js');
  const { initAirspacePanel } = await g.import('panels/airspace/airspace-panel.js');
  const k = await airspaceFrames(d);
  const me = as(...hats);
  const sent = [];
  ws.setEfspSender('_sendEfsp', (m) => { sent.push(wire(m)); return true; });
  initAirspacePanel(host);
  const show = () => { const f = k.wire.frameFor(me); if (f) dispatchEfspMessage(wire(f)); };
  const all = (el = host) => descendants(el);
  const text = (el) => [el.textContent, ...el.children.map(text)].filter(Boolean).join(' ');
  const p = { k, host, body, sent, show, all, text, dispatch: dispatchEfspMessage,
    /** The server's answer to the last message, then what changed. */
    async answer() { dispatchEfspMessage(wire(await k.wire.handle(me, sent.at(-1)))); show(); await turns(); },
    rows: () => all().filter(e => e.dataset.row),
    row: (key) => all().find(e => e.dataset.row === key),
    button: (key, label) => all(p.row(key)).find(e => e.tagName === 'button' && e.textContent === label),
    input: () => all().find(e => e.tagName === 'input') ?? null,
    open(key, label) { p.button(key, label).fire('click'); return p.input(); },
    type(value) { p.input().value = value; p.input().fire('input'); },
    key(name) { p.input().fire('keydown', { key: name }); },
    pressOn(target) { for (const fn of onDocument.click) fn({ target }); },
  };
  return p;
}
const TWO = () => [booked(1, LOW, '1800', '1930'), booked(2, HIGH, '2000', '2100', ['COLT21', 'COLT22'])];

test('what a field sends: its own change, nothing when it says the same', async () => {
  const { editOf } = await freshGraph().import('panels/airspace/field-edit.js');
  const row = { bookingId: 'b', block: '5000–FL150', start: '1845', end: '1930', callsigns: [{ callsign: 'VIPER11' }] };
  const was = { kind: 'callsign', from: 'VIPER11' };
  const add = { kind: 'callsign', from: null };
  for (const [field, typed, want] of [
    [{ kind: 'block' }, ' 090b180 ', { kind: 'block', bookingId: 'b', text: '090B180' }],
    [{ kind: 'start' }, '1850', { kind: 'start', bookingId: 'b', text: '1850' }],
    [{ kind: 'end' }, '2015', { kind: 'end', bookingId: 'b', text: '2015' }],
    [was, 'viper12', { kind: 'callsign', bookingId: 'b', from: 'VIPER11', to: 'VIPER12' }],
    [was, '  ', { kind: 'callsign', bookingId: 'b', from: 'VIPER11', to: null }],
    [add, 'colt21', { kind: 'callsign', bookingId: 'b', from: null, to: 'COLT21' }],
    [{ kind: 'block' }, '5000-fl150', null], [{ kind: 'block' }, '', null], [{ kind: 'start' }, '1845', null], [{ kind: 'end' }, ' ', null],
    [was, 'viper11', null], [add, '', null],
  ]) assert.deepEqual(editOf(row, field, typed), want, `${field.kind} ${typed}`);
  const place = { airspaceId: 'P-7', bookingId: null, block: 'GND–UNL', start: null, end: null, callsigns: [] };
  assert.deepEqual(editOf(place, add, 'viper11'), { kind: 'entry', airspaceId: 'P-7', from: null, to: 'VIPER11' }, 'a row without a booking');
});

test('a row: code, block, times, HOT or COLD and its callsigns; without the right to change it, no button', async () => {
  const p = await panel({ bookings: TWO() });
  p.show();
  assert.deepEqual(p.rows().map(r => r.dataset.row), ['1', 'P-7', '2'], 'OPS uses P-7, so it is always listed for it');
  assert.match(p.text(p.row('1')), /MOAE 5000–15000 1800 – 1930 HOT/);
  assert.match(p.text(p.row('2')), /COLD \+ COLT21 COLT22/);
  assert.equal(p.all(p.row('1'))[0].title, 'MOA EAST, MOA');
  const other = await panel({ hats: ['GC'], bookings: TWO() });
  other.show();
  assert.equal(other.rows().length, 2);
  assert.deepEqual(other.all().filter(e => e.tagName === 'button'), []);
});

test('inside is bright, a callsign that waits is dim', async () => {
  const p = await panel({ bookings: [booked(1, LOW, '1800', '1930', ['UZI31'])] });
  const f = p.k.make('VIPER11');
  p.k.points.set(f, { lat: 37.4, lon: 36.9, altFt: 9000 });
  await p.k.run(as('OPS'), { kind: 'callsign', bookingId: '1', from: null, to: 'VIPER11' });
  p.show();
  assert.match(p.button('1', 'VIPER11').className, /is-inside/);
  assert.match(p.button('1', 'UZI31').className, /is-waiting/);
});

test('HOT and COLD are one click, shown when the server has answered', async () => {
  const p = await panel({ bookings: TWO() });
  p.show();
  p.button('1', 'HOT').fire('click');
  p.button('1', 'HOT').fire('click');
  assert.deepEqual(p.sent.map(m => m.change), [{ kind: 'cold', bookingId: '1' }], 'one while the answer is under way');
  assert.ok(p.row('1'), 'nothing is shown before the answer');
  await p.answer();
  assert.equal(p.row('1'), undefined);
  p.button('2', 'COLD').fire('click');
  assert.deepEqual(p.sent.at(-1).change, { kind: 'hot', bookingId: '2' });
});

test('Enter sends, Esc and a press elsewhere do not, and an unchanged field just closes', async () => {
  const p = await panel({ bookings: TWO() });
  p.show();
  assert.equal(p.open('1', '1930').value, '1930');
  assert.equal(document.activeElement, p.input());
  p.key('Enter');
  assert.equal(p.input(), null);
  p.open('1', '1930'); p.type('2000'); p.key('Escape');
  assert.equal(p.input(), null);
  p.open('1', '1930'); p.type('2000');
  p.pressOn(p.input());
  assert.ok(p.input(), 'a press in the field itself stays');
  p.pressOn(p.body);
  assert.equal(p.input(), null);
  assert.deepEqual(p.sent, []);
  p.open('1', '1930'); p.type('1945'); p.key('Enter');
  assert.deepEqual(p.sent[0].change, { kind: 'end', bookingId: '1', text: '1945' });
  await p.answer();
  assert.equal(p.input(), null);
  assert.ok(p.button('1', '1945'));
});

test('a change of the row while a controller types keeps the field, the text and the caret', async () => {
  const p = await panel({ bookings: TWO() });
  p.show();
  const field = p.open('1', '5000–15000');
  p.type('090B1');
  [field.selectionStart, field.selectionEnd] = [3, 3];
  await p.k.run(as('CTR'), { kind: 'end', bookingId: '1', text: '1950' });
  p.show();
  assert.ok(p.button('1', '1950'), 'the row is new');
  assert.equal(p.input(), field);
  assert.deepEqual([field.value, field.selectionStart, field.selectionEnd], ['090B1', 3, 3]);
  assert.equal(document.activeElement, field);
  await p.k.run(as('CTR'), { kind: 'cold', bookingId: '2' });
  await p.k.run(as('CTR'), { kind: 'cold', bookingId: '1' });
  p.show();
  assert.equal(p.input(), null, 'its row is gone');
});

test('what another controller changed meanwhile is not sent back by an Enter on the old text', async () => {
  const p = await panel({ bookings: TWO() });
  p.show();
  p.open('1', '1930');
  await p.k.run(as('CTR'), { kind: 'end', bookingId: '1', text: '1950' });
  p.show();
  p.key('Enter');
  assert.deepEqual(p.sent, []);
  assert.equal(p.input(), null);
});

test('a refusal stands under its row, keeps the typed text, and goes with the next key', async () => {
  const p = await panel({ bookings: [booked(1, LOW, '1800', '1930'), booked(3, LOW, '1945', '2045', ['UZI31'])] });
  p.show();
  p.open('1', '1930'); p.type('2000'); p.key('Enter');
  await p.answer();
  assert.match(p.text(p.row('1')), /5000–15000 booked 1945–2045 UZI31/);
  assert.equal(p.input().value, '2000');
  p.type('194');
  assert.doesNotMatch(p.text(p.row('1')), /booked/);
});

test('callsigns: + adds one, an emptied one goes', async () => {
  const p = await panel({ bookings: TWO() });
  p.show();
  p.open('2', '+'); p.type('colt23'); p.key('Enter');
  assert.deepEqual(p.sent.at(-1).change, { kind: 'callsign', bookingId: '2', from: null, to: 'COLT23' });
  await p.answer();
  assert.ok(p.button('2', 'COLT23'));
  p.open('2', 'COLT21'); p.type(''); p.key('Enter');
  await p.answer();
  assert.equal(p.button('2', 'COLT21'), undefined);
});

test('a prohibited area\'s row: + lets a flight with a strip in, its limits are no button, an emptied one goes (H307)', async () => {
  const p = await panel();
  const viper = p.k.make('VIPER11');
  p.show();
  assert.match(p.text(p.row('P-7')), /P-7 GND–UNL/);
  assert.deepEqual(p.all(p.row('P-7')).filter(e => e.tagName === 'button').map(e => e.textContent), ['+']);
  p.open('P-7', '+'); p.type('viper11'); p.key('Enter');
  assert.deepEqual(p.sent.at(-1).change, { kind: 'entry', airspaceId: 'P-7', from: null, to: 'VIPER11' });
  await p.answer();
  assert.ok(p.button('P-7', 'VIPER11'));
  assert.ok(Object.values(p.k.store.world().relations).some(r => r.kind === 'airspaceEntry' && r.parties[0].flightId === viper && r.state === 'GRANTED'));
  p.open('P-7', '+'); p.type('hawk31'); p.key('Enter');
  await p.answer();
  assert.match(p.text(p.row('P-7')), /no strip: HAWK31/);
  p.key('Escape');
  p.open('P-7', 'VIPER11'); p.type(''); p.key('Enter');
  await p.answer();
  assert.equal(p.button('P-7', 'VIPER11'), undefined);
  const other = await panel({ hats: ['CTR'] });
  other.show();
  assert.equal(other.row('P-7'), undefined, 'not its area, and nobody let in');
});

test('the head: OLD while the SOT is away, NO AIRSPACE DATA when nothing is known, + only for one who may', async () => {
  const p = await panel();
  assert.equal(p.text(p.host), '', 'nothing before the first snapshot');
  p.show();
  assert.equal(p.text(p.host.children[0]), '+');
  p.dispatch({ version: 1, type: 'airspace-delta', state: 'OLD', rows: [], words: {} });
  assert.match(p.text(p.host), /OLD/);
  p.dispatch({ version: 1, type: 'airspace-snapshot', state: 'NONE', areas: [], rows: [], words: {} });
  assert.equal(p.text(p.host), 'NO AIRSPACE DATA');
  const other = await panel({ hats: ['GC'] });
  other.show();
  assert.equal(other.text(other.host), 'NONE HOT OR BOOKED', 'and no +');
});

test('+ lists what may go hot, then takes a block and an end; the whole area and no end are the server\'s to fill', async () => {
  const p = await panel();
  p.show();
  const press = (label) => { const b = p.all(p.body).find(e => e.tagName === 'button' && p.text(e).startsWith(label)); b.fire('click'); };
  const inputs = () => p.all(p.body).filter(e => e.tagName === 'input');
  p.all().find(e => e.textContent === '+').fire('click');
  assert.deepEqual(p.all(p.body).filter(e => e.tagName === 'button').map(e => e.textContent), ['BULL', 'MOAE', 'MOAN', 'R-101', 'W-12']);
  press('MOAE');
  assert.equal(inputs()[0].value, '5000–FL300');
  inputs()[0].fire('keydown', { key: 'Enter' });
  assert.deepEqual(p.sent.at(-1).change, { kind: 'book', airspaceId: 'MOAE', block: null, end: null });
  await p.answer();
  assert.equal(inputs().length, 0);
  assert.equal(p.rows().filter(r => r.dataset.row !== 'P-7').length, 1, 'the new booking, beside P-7, which OPS uses');
  p.all().find(e => e.textContent === '+').fire('click');
  press('MOAE');
  inputs()[0].value = '060B070'; inputs()[1].value = '2000';
  inputs()[1].fire('keydown', { key: 'Enter' });
  assert.deepEqual(p.sent.at(-1).change, { kind: 'book', airspaceId: 'MOAE', block: '060B070', end: '2000' });
  await p.answer();
  assert.equal(inputs().length, 2, 'refused: the form stays');
  assert.match(p.text(p.body), /booked/);
});
