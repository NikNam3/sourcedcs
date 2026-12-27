/* FORMATION (panels/ship/formation/): the escorts' rows, stations set but not sent, and the words of its keys. */
import test from 'node:test';
import assert from 'node:assert/strict';
import { keysIn, load, look, placeOf, text } from './helpers/ship-kit.mjs';
import { draftAt, formationAlarms, formationsOf, problemOf, readBearing, readName, readRange, rowsOf, wordsOf } from '../app/public/js/panels/ship/formation/formation-model.js';
import { formationSlots } from '../app/public/js/panels/ship/formation/formation-view.js';
import { placeAt } from '../app/public/js/panels/ship/formation/board.js';

const may = () => ({ hat: 'H', reason: '' });
const slots = (more = {}) => formationSlots({ look: look(), drafts: {}, picked: null, may, ...more });

test('a row for each escort of the file, seen or not', () => {
  load((f) => { f.picture.escorts = f.picture.escorts.filter(e => e.id !== 'CG1'); });
  const rows = rowsOf(look(), {});
  assert.deepEqual(rows.map(r => [r.id, r.isSeen, r.isAway]), [['CG1', false, false], ['DDG1', true, false], ['DDG2', true, true]]);
  assert.ok(rows[1].offNm < 0.3 && rows[2].offNm > 5);
  assert.match(text(slots().list), /CG1 – – – DDG1 \d{3} 6\.0 – IN DDG2/);
});

test('several stations go out as one line, bearings right of the course for flying', () => {
  load((f) => { f.picture.formation.axisDeg = 270; });
  assert.deepEqual(draftAt(look(), 10.4, 4.26), [100, 4.3]);
  assert.deepEqual(draftAt(look(), 269.8, 4), [0, 4], 'never 360');
  assert.equal(wordsOf({ DDG1: [5, 4.3], CG1: [180, 6] }), 'STN DDG1 005/4.3 CG1 180/6');
});

test('too near the carrier or another ship cannot be accepted; the plane guard is not at its own station', () => {
  load();
  const own = look().steering.stations.CG1;
  assert.equal(problemOf(look(), { DDG1: [10, 0.5] }, 'DDG1'), 'UNDER 1 NM FROM CVN72');
  assert.equal(problemOf(look(), { DDG1: own }, 'DDG1'), 'UNDER 1 NM FROM CG1');
  const one = slots({ drafts: { DDG1: own }, picked: 'DDG1' }).one;
  assert.match(text(one), /UNDER 1 NM FROM CG1/);
  assert.ok(keysIn(one).find(k => k.a === 'accept').isOff);
  load((f) => { placeOf(f).facts.shipOrder.values.guard = 'CG1'; });
  assert.equal(problemOf(look(), { DDG1: own }, 'DDG1'), '');
});

test('own formations: named, chosen, deleted; the file\'s cannot be', () => {
  load((f) => { placeOf(f).facts.ownFormations.values.saved = { NIGHT: {} }; placeOf(f).steering.formation = 'NIGHT'; });
  assert.deepEqual(formationsOf(look()), { fixed: ['OPS', 'COLUMN'], saved: ['NIGHT'], name: 'NIGHT', isOwn: true });
  assert.ok(!keysIn(slots().form).find(k => k.a === 'drop').isOff);
  load((f) => { placeOf(f).steering.formation = 'OPS'; });
  assert.ok(keysIn(slots().form).find(k => k.a === 'drop').isOff);
  assert.deepEqual([readName('NIGHT-2'), readName('A B'), readBearing('0'), readBearing('360'), readRange('4.5'), readRange('4.55')], ['NIGHT-2', null, null, 360, 4.5, null]);
});

test('a ship in the way of jets: by where it is with the deck open, by where it belongs before', () => {
  const inWay = (f) => { f.picture.escorts[1].isInWay = true; };
  load(inWay);
  assert.ok(!formationAlarms(look(), rowsOf(look(), {})).some(a => /LANE/.test(a.text)));
  load((f) => { inWay(f); Object.assign(placeOf(f).facts.airPlan.values.windows[1], { state: 'OPEN', openedAt: f.now }); });
  assert.deepEqual(formationAlarms(look(), rowsOf(look(), {})), [{ text: 'DDG1 IN LANE', isRed: true }]);
});

test('a point of the board is a bearing and miles, never beyond the last ring', () => {
  assert.deepEqual(placeAt(300, 0), { bearingDeg: 0, nm: 10 });
  assert.equal(Math.round(placeAt(400, 300).bearingDeg), 90);
});

test('a ship nobody steers: no escorts, no error', () => {
  load((f) => { delete placeOf(f).steering; f.picture.escorts = []; f.picture.formation.axisDeg = null; });
  assert.deepEqual(keysIn(slots().form).filter(k => !k.isOff), []);
});
