/* AIR PLAN (panels/ship/airplan/): the hours, a window's line, and the words of its keys, on a session of the real server. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { keysIn, load, look, placeOf, text, MIN } from './helpers/ship-kit.mjs';
import { hhmm } from '../app/public/js/panels/ship/values.js';
import { chartOf, dragged, leastMinutes, movedTo, nextEvent, planAlarms, readTime, shownWindow, troubleOf } from '../app/public/js/panels/ship/airplan/airplan-model.js';
import { planSlots } from '../app/public/js/panels/ship/airplan/airplan-view.js';

const windowsOf = (f) => placeOf(f).facts.airPlan.values.windows;
const may = () => ({ hat: 'H', reason: '' });
const slots = (more = {}) => { const l = look(), shown = shownWindow(l, more.picked); return planSlots({ look: l, shown, picks: { picked: shown?.id ?? null }, may, asking: null, ...more }); };

test('the next window is under the strip; one that is over is gone', () => {
  load();
  assert.deepEqual(look().windows.map(w => w.label), ['R1', 'L2']);
  assert.match(text(slots().line), /^RECOVERY R1 START \d{4} MIN 20 END \d{4} TANKERS 0 1 2 BRC \d{3} WIND 27 0 TIME TO GO 0:1\d REMOVE$/);
  assert.match(text(slots({ picked: 'W3' }).line), /^LAUNCH L2 .* EBRC /);
});

test('an event: the next number, 90 minutes after the last launch, landed 110 after its own', () => {
  load();
  const [launch, recovery] = nextEvent(look());
  assert.match(launch, /^WIN LAUNCH \d{4} E3$/);
  assert.match(recovery, /^WIN RECOVERY \d{4} E3$/);
  const minutes = (t) => Number(t.slice(-7, -5)) * 60 + Number(t.slice(-5, -3));
  assert.equal((minutes(recovery) - minutes(launch) + 1440) % 1440, 110);
  load((f) => { placeOf(f).facts.airPlan.values.windows = []; });
  assert.match(nextEvent(look())[0], /E1$/);
  assert.equal(shownWindow(look(), null), null);
  assert.equal(slots().line.text, '');
});

test('what keeps a window from being as asked', () => {
  const f = load((x) => { Object.assign(placeOf(x).steering.windows.W3, { lateMin: 6.2 }); x.picture.windows.W2 = { ...x.picture.windows.W2, isRight: false }; });
  assert.ok(f);
  const [w2, w3] = look().windows;
  assert.deepEqual([troubleOf(look(), w2), troubleOf(look(), w3)], ['WIND OUT OF LIMITS', `NOW ${hhmm(placeOf(f).steering.windows.W3.startAt)}, PLANNED ${hhmm(w3.startAt)}`]);
  assert.deepEqual(planAlarms(look()).map(a => a.text), ['RECOVERY R1 WIND OUT OF LIMITS', `LAUNCH L2 NOW ${hhmm(placeOf(f).steering.windows.W3.startAt)}, PLANNED ${hhmm(w3.startAt)}`]);
  assert.equal(troubleOf(look(), { ...w3, asap: true }), '', 'as soon as she can is never late');
  load((x) => { placeOf(x).facts.shipOrder.state = 'MANUAL'; });
  assert.equal(troubleOf(look(), look().windows[0]), 'MANUAL STEERING');
});

test('what a window will lack, as the ship says it: a deck that is ready by its start, a tanker that can take off', () => {
  load((f) => {
    placeOf(f).steering.windows.W3.startAt = placeOf(f).facts.airPlan.values.windows.find(w => w.id === 'W3').startAt;
    f.picture.windows = {};
    f.picture.deck = { ...f.picture.deck, late: [{ window: 'W2', readyAt: f.now + 20 * MIN }] };
    placeOf(f).tankers = { tankers: [], missing: [{ window: 'W2', why: 'NO_LAUNCH' }, { window: 'W2', why: 'SOMETHING_NEW' }] };
  });
  const said = planAlarms(look()).filter(a => a.v === 'W2').map(a => a.text);
  assert.deepEqual(said, [`RECOVERY R1 DECK READY ${hhmm(look().now + 20 * MIN)}`, 'RECOVERY R1 TANKER: NO LAUNCH BEFORE IT', 'RECOVERY R1 TANKER: NOT ON DECK']);
  load((f) => { delete f.picture.deck?.late; });
  assert.ok(planAlarms(look()).every(a => !/DECK READY/.test(a.text)), 'an older crc-sync says nothing of it');
});

test('one whose start has come but not the ship: how late it is, and what she does', () => {
  load((f) => { windowsOf(f)[1].startAt = f.now - MIN; delete placeOf(f).steering.windows.W2; f.picture.motion = { ...f.picture.motion, state: 'TURNING' }; });
  assert.match(text(slots({ picked: 'W2' }).line), / LATE 0:01(:00)? TURNING REMOVE$| LATE 1:00 TURNING REMOVE$/);
});

test('an open window: its start stands, it can be closed, and is no shorter than it has run', () => {
  load((f) => { Object.assign(windowsOf(f)[1], { state: 'OPEN', openedAt: f.now - 12 * MIN }); });
  const [w] = look().windows, line = slots().line;
  assert.equal(look().running.id, 'W2');
  assert.equal(leastMinutes(look(), w), 15);
  assert.ok(keysIn(line).find(k => k.a === 'at').isOff);
  assert.equal(keysIn(line).find(k => k.a === 'x').text, 'CLOSE');
  assert.match(text(line), /TIME LEFT 0:08/);
});

test('the strip: windows and her way in minutes, sunset when it is in view', () => {
  load();
  const c = chartOf(look());
  assert.ok(c.windows.every(w => w.at > 0 && w.minutes > 0) && c.way.length > 2 && c.way.every(s => s.from >= 0 && s.to <= 360 && s.courseDeg !== null));
  assert.equal(c.now, 15);
  load((f) => { f.picture.sunsetAt = f.now + 60 * MIN; });
  assert.equal(chartOf(look()).sunset, 75);
  load((f) => { f.picture.sunsetAt = f.now + 9 * 60 * MIN; });
  assert.equal(chartOf(look()).sunset, null);
});

test('a drag goes in steps of five minutes and never under the least', () => {
  const at = 100 * 5 * MIN;
  assert.deepEqual(dragged({ at, minutes: 20, by: 7.4, isEdge: false, least: 5 }), { at: at + 5 * MIN, minutes: 20 });
  assert.deepEqual(dragged({ at, minutes: 20, by: -40, isEdge: true, least: 15 }), { at, minutes: 15 });
});

test('a typed time is the nearest one to come, over midnight too', () => {
  const now = Date.UTC(2020, 5, 1, 23, 50);
  assert.equal(readTime('0010', now), now + 20 * MIN);
  assert.equal(readTime('2340', now), null, 'over, and the server would read it as ten minutes ago');
  assert.deepEqual([readTime('2460', now), readTime('12', now)], [null, null]);
});

test('a window let go somewhere waits there, then stands where the ship can be ready, and that is no alarm', () => {
  const f = load(), w = look().windows[1], at = w.startAt - 30 * MIN, asked = { id: w.id, at, minutes: w.minutes, was: w.startAt, isSeen: false };
  assert.equal(movedTo(look(), asked), null, 'not said yet');
  const c = chartOf(look(), { asked });
  assert.deepEqual([c.windows[1].at, c.windows[1].isNew, c.ghost], [(at - look().now) / MIN + 15, true, null], 'where it was let go, not where it was');
  assert.match(slots({ picks: { picked: w.id, asked }, shown: w }).line.text, /class="wait"/);
  load((x) => { Object.assign(windowsOf(x).find(o => o.id === w.id), { startAt: at, isNew: true }); placeOf(x).steering.windows[w.id].lateMin = 12; });
  assert.equal(movedTo(look(), asked), null);
  assert.equal(troubleOf(look(), look().windows.find(o => o.id === w.id)), '', 'her route is still being made');
  load((x) => { windowsOf(x).find(o => o.id === w.id).startAt = at + 12 * MIN; });
  assert.equal(movedTo(look(), asked), null, 'her route is not here yet: no jump to the old place');
  load((x) => { windowsOf(x).find(o => o.id === w.id).startAt = at + 12 * MIN; placeOf(x).steering.windows[w.id].startAt = at + 12 * MIN; });
  assert.equal(movedTo(look(), asked), at + 12 * MIN);
  load((x) => { windowsOf(x).find(o => o.id === w.id).startAt = at; placeOf(x).steering.windows[w.id].startAt = at; });
  assert.equal(movedTo(look(), asked), false, 'as asked: nothing to say');
  assert.ok(f);
});

test('a window that began before the strip does is cut off at its edge, with its outline whole', () => {
  load((f) => { Object.assign(windowsOf(f).find(w => w.id === 'W2'), { state: 'OPEN', startAt: f.now - 25 * MIN, openedAt: f.now - 25 * MIN, minutes: 60 }); });
  const [, left, wide] = slots().chart.text.match(/data-k="W2"><rect class="bx" x="([^"]+)" y="20" width="([^"]+)"/).map(Number);
  const end = 860 * (15 + 35) / 360; // the strip begins a quarter of an hour ago
  assert.ok(left > 0 && left < 1, String(left));
  assert.ok(Math.abs(left + wide - end) < 1, `${left + wide} is not ${end}`);
});
