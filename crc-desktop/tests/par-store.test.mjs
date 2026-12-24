/* The PAR picture this session holds (panels/par/par-store.js, par-messages.js; crc-sync docs/adr/0190): frames, the
 * empty frame, the picks kept while what they name is in the picture. */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as S from '../app/public/js/panels/par/par-store.js';
import { shownApproach, shownFlight } from '../app/public/js/panels/par/par-model.js';
import { dispatchEfspMessage } from '../app/public/js/panels/efsp/efsp-message-registry.js';
import { markEfspChanged, onEfspChanged } from '../app/public/js/panels/efsp/efsp-change-bus.js';
import '../app/public/js/panels/par/par-messages.js';

const approach = (id, flights = []) => ({ id, field: 'LTAG', flights });
const frame = (approaches) => ({ version: 1, type: 'par-picture', at: 0, approaches });

test('a par-picture frame is kept and marks the par topic; an empty frame clears the picture', () => {
  let marked = 0;
  onEfspChanged('par', () => { marked += 1; });
  assert.equal(dispatchEfspMessage(frame([approach('LTAG/05')])), true);
  assert.equal(marked, 1);
  const p = S.parPicture();
  assert.deepEqual(p.approaches.map(a => a.id), ['LTAG/05']);
  assert.ok(Number.isFinite(p.receivedAt));
  dispatchEfspMessage(frame([]));
  assert.deepEqual(S.parPicture(), { approaches: [], receivedAt: null });
  assert.equal(marked, 2);
});

test('the picks are kept while what they name is in the picture; a new approach pick drops the flight pick', () => {
  S.applyParPicture(frame([approach('LTAG/05', [{ flightId: 'f1', plot: null }, { flightId: 'f2', plot: { rangeNm: 2 } }]), approach('LTAG/23')]), 1);
  const picks = S.openParPicks();
  picks.pickApproach('LTAG/05');
  picks.pickFlight('f1');
  const { approaches } = S.parPicture();
  const a = shownApproach(approaches, picks.approach);
  assert.equal(shownFlight(a, { pick: picks.flight }).flightId, 'f1');
  S.applyParPicture(frame([approach('LTAG/05', [{ flightId: 'f2', plot: { rangeNm: 2 } }])]), 2);
  assert.equal(shownFlight(shownApproach(S.parPicture().approaches, picks.approach), { pick: picks.flight }).flightId, 'f2', 'f1 left: the nearest');
  picks.pickApproach('LTAG/23');
  assert.deepEqual([picks.approach, picks.flight], ['LTAG/23', null]);
  picks.close();
  assert.equal(shownApproach(S.parPicture().approaches, 'LTAG/23').id, 'LTAG/05', 'not in the picture: the first');
});

test('a new connection forgets the old picture and keeps the pick', () => {
  S.applyParPicture(frame([approach('LTAG/05'), approach('LTAN/19')]), 1);
  const picks = S.openParPicks();
  picks.pickApproach('LTAN/19');
  markEfspChanged('snapshot');
  assert.deepEqual(S.parPicture(), { approaches: [], receivedAt: null });
  assert.equal(picks.approach, 'LTAN/19');
});

test('signed off at the picked field: the pick is over, and does not come back with the approach', () => {
  S.applyParPicture(frame([approach('LTAG/05'), approach('LTAN/19')]), 1);
  const picks = S.openParPicks();
  picks.pickApproach('LTAN/19');
  S.applyParPicture(frame([approach('LTAG/05')]), 2);
  assert.equal(picks.approach, null);
  S.applyParPicture(frame([approach('LTAG/05'), approach('LTAN/19')]), 3);
  assert.equal(shownApproach(S.parPicture().approaches, picks.approach, 'LTAG/05').id, 'LTAG/05');
});

test('two PAR panels: each has its own picks, and the second leaves to the first what that one shows', () => {
  const [f1, f2] = [{ flightId: 'f1' }, { flightId: 'f2' }];
  const list = [approach('LTAG/05', [f1]), approach('LTAN/19', [f2])];
  const [one, two] = [S.openParPicks(), S.openParPicks()];
  const draw = (p, approaches = list) => { p.shown = shownApproach(approaches, p.approach, p.shown, p.others())?.id ?? null; return p.shown; };
  assert.deepEqual([draw(one), draw(two)], ['LTAG/05', 'LTAN/19']);
  assert.deepEqual([draw(one), draw(two)], ['LTAG/05', 'LTAN/19'], 'and stays so');

  one.pickApproach('LTAN/19');
  assert.deepEqual([draw(one), draw(two)], ['LTAN/19', 'LTAG/05'], 'picked in one: the other takes the one left');
  one.pickApproach(null);
  assert.deepEqual([draw(one), draw(two)], ['LTAN/19', 'LTAG/05']);

  const only = [approach('LTAG/05', [f1])];
  assert.deepEqual([draw(one, only), draw(two, only)], ['LTAG/05', 'LTAG/05'], 'a single approach: both show it');
  assert.deepEqual([draw(one), draw(two)], ['LTAG/05', 'LTAN/19'], 'the later panel gives way');

  const landed = [approach('LTAG/05'), approach('LTAN/19', [f2])];
  assert.deepEqual([draw(one, landed), draw(two, landed)], ['LTAG/05', 'LTAN/19'], 'no panel takes the flight another is talking down');
  one.close(); two.close();
});
