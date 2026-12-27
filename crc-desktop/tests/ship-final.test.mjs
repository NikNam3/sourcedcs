// FINAL (panels/ship/final): who is on the final bearing, how far off the glidepath, whom the scopes follow.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { load, look, placeOf, text } from './helpers/ship-kit.mjs';
import { createPast, followed, headingsOf, jetsOnFinal, lampOf, wantedFt } from '../app/public/js/panels/ship/final/final-model.js';
import { plot } from '../app/public/js/panels/ship/final/final-plot.js';

const see = (f, side, more, recovery = {}) => {
  const jet = f.snapshot.shipAircraft.find(a => a.side === side);
  Object.assign(f.picture.jets.find(j => j.id === jet.id), { phase: 'FINAL', acrossM: 0 }, more);
  Object.assign(jet.facts.recovery, { state: 'COMMENCED', values: { ...jet.facts.recovery.values, ...recovery } });
};
const two = (f) => { see(f, '405', { behindNm: 2, altFt: 780 }, { approach: 'A' }); see(f, '406', { behindNm: 5, altFt: 1200, acrossM: 300 }, { approach: 'B' }); };

test('level at 1,200 ft, then down to the hook', () => {
  assert.equal(wantedFt(8), 1200);
  assert.ok(Math.abs(wantedFt(0) - 60) < 1 && Math.abs(wantedFt(1) - 432) < 2);
  assert.ok(wantedFt(1, 1) > wantedFt(1) && wantedFt(1, -0.5) < wantedFt(1));
});

test('off the glidepath and off the bearing are marked, the picked one is followed', () => {
  load(two);
  const jets = jetsOnFinal(look(), createPast());
  assert.deepEqual(jets.map(j => [j.side, j.isHigh, j.isWide]), [['405', false, false], ['406', false, true]]);
  assert.equal(followed(jets, { lane: 'A', picked: null }).side, '405');
  assert.equal(followed(jets, { lane: 'B', picked: null }).side, '406');
  assert.equal(followed(jets, { lane: 'A', picked: jets[1].id }).side, '405'); // the other approach has it
  assert.ok(text(plot(jets, { main: jets[0], isMine: () => true })).includes('405'));
  load(f => { two(f); see(f, '405', { behindNm: 2, altFt: 1100 }); });
  assert.equal(jetsOnFinal(look(), createPast())[0].isHigh, true);
});

test('the heading to hold leans into the wind; its own from where it drifts to', () => {
  load(f => { two(f); Object.assign(f.picture.overDeck, { alongKt: 25, acrossKt: 0 }); });
  const past = createPast(), of = () => { past.note(look()); return headingsOf(jetsOnFinal(look(), past)[0], look()); }, still = of();
  assert.ok(Math.abs(still.hold - still.now) < 0.01);
  load(f => { two(f); Object.assign(f.picture.overDeck, { alongKt: 25, acrossKt: 10 }); see(f, '405', { behindNm: 1.8, altFt: 700, acrossM: 60 }); });
  const { hold, now } = of();
  assert.ok(hold > still.hold + 1, 'wind from the right');
  assert.ok(now > hold, 'it drifts right');
});

test('the lamp: turning before anything, launching only while the landing area is closed', () => {
  load(f => { f.picture.motion = { state: 'TURNING' }; });
  assert.equal(lampOf(look()), 'TURN');
  load(f => { f.picture.motion = { state: 'STEADY' }; placeOf(f).facts.landingArea.state = 'FOUL'; });
  assert.equal(lampOf(look()), 'FOUL');
});
