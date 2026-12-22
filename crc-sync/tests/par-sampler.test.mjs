// The PAR picture (src/par/sampler.js; docs/adr/0112, 0190): a plot only when DCS moved the aircraft and it is in the
// volume, its age on the wall clock, the trail, a fresh trail when a flight comes back, and the other returns (airborne,
// in the volume, no id, never a worked flight).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { DIRECTORY, TUNING, LTAG_FT, onFinal, trackOn } from './helpers/par-kit.mjs';

const require = createRequire(import.meta.url);
const { createParSampler } = require('../src/par/sampler.js');

function rig(world, { airborne = () => true, elevationFt = () => LTAG_FT, wind = null } = {}) {
  const tracks = new Map();
  let now = 1_000_000;
  let w = world;
  const sampler = createParSampler({
    directory: DIRECTORY, world: () => w, trackOf: (id) => tracks.get(String(id)) ?? null, tracks: () => [...tracks.values()],
    airborneOf: airborne, elevationFt, variationAt: () => 5, convergenceAt: () => 0, fieldWindOf: () => wind,
    wallClock: { now: () => now }, tuning: TUNING,
  });
  return {
    sampler,
    fly: (t) => tracks.set(String(t.id), t),
    gone: (id) => tracks.delete(String(id)),
    advance: (ms) => { now += ms; },
    setWorld: (x) => { w = x; },
    tick: () => sampler.tick(),
  };
}
const HELD = ['HELD', { holder: 'PAR' }];
const at05 = (pictures) => pictures.find(p => p.id === 'LTAG/05');

test('a worked flight on the glidepath: one plot, measured exactly, age 0; the approach rides with it', () => {
  const r = rig(onFinal(HELD));
  r.fly(trackOn(11, 5));
  const p = at05(r.tick());
  assert.equal(p.flights.length, 1);
  const [f] = p.flights;
  assert.equal(f.flightId, 'f1');
  assert.deepEqual(f.positionIds, ['PAR']);
  assert.equal(f.plot.rangeNm, 5);
  assert.equal(f.plot.elevDevFt, 0);
  assert.equal(f.plotAgeMs, 0);
  assert.deepEqual(f.trail, []);
  assert.equal(f.headings.current, 48);
  assert.deepEqual(p.others, []);
  assert.deepEqual(at05(r.sampler.pictures()).flights[0].plot, f.plot, 'pictures() is the last tick');
});

test('no move: the plot stays and ages on the wall clock; the next fix is a fresh plot and the old one joins the trail', () => {
  const r = rig(onFinal(HELD));
  r.fly(trackOn(11, 5));
  r.tick();
  r.advance(3200);
  const stale = at05(r.tick()).flights[0];
  assert.equal(stale.plotAgeMs, 3200);
  assert.equal(stale.trail.length, 0);
  r.fly(trackOn(11, 4.9));
  const fresh = at05(r.tick()).flights[0];
  assert.equal(fresh.plotAgeMs, 0);
  assert.equal(fresh.plot.rangeNm, 4.9);
  assert.deepEqual(fresh.trail.map(t => t.rangeNm), [5]);
  assert.equal(Object.hasOwn(fresh.trail[0], 'gsKt'), false, 'a trail entry has no speeds');
});

test('the trail keeps the last trailPlots plots, oldest first', () => {
  const r = rig(onFinal(HELD));
  for (let i = 0; i < 20; i++) { r.fly(trackOn(11, 8 - i * 0.1)); r.tick(); }
  const t = at05(r.tick()).flights[0].trail;
  assert.equal(t.length, 12);
  assert.ok(Math.abs(t[0].rangeNm - 7.3) < 1e-9 && Math.abs(t[11].rangeNm - 6.2) < 1e-9, '20 plots: the 19 before the last, the newest 12');
});

test('outside the volume: no new plot (a climb-out above 7 degrees ages the last one)', () => {
  const r = rig(onFinal(HELD));
  r.fly(trackOn(11, 3));
  r.tick();
  r.advance(1000);
  r.fly(trackOn(11, 2.5, { heightFt: 2.5 * 6076.12 * Math.tan(9 * Math.PI / 180) }));
  const f = at05(r.tick()).flights[0];
  assert.equal(f.plot.rangeNm, 3);
  assert.equal(f.plotAgeMs, 1000);
});

test('a flight no longer worked loses its state: back on the final it starts a fresh trail', () => {
  const r = rig(onFinal(HELD));
  r.fly(trackOn(11, 5)); r.tick();
  r.fly(trackOn(11, 4.8)); r.tick();
  r.setWorld(onFinal(['HELD', { holder: 'AP' }]));
  assert.deepEqual(at05(r.tick()).flights, []);
  r.setWorld(onFinal(HELD));
  r.fly(trackOn(11, 4.6));
  const f = at05(r.tick()).flights[0];
  assert.deepEqual(f.trail, []);
  assert.equal(f.plot.rangeNm, 4.6);
});

test('a worked flight with no track: no plot, no age (the panel says so)', () => {
  const r = rig(onFinal(HELD));
  const f = at05(r.tick()).flights[0];
  assert.equal(f.plot, null);
  assert.equal(f.plotAgeMs, null);
});

test('elevation INOP (no TDZE): the plot keeps range and azimuth, no elevation figures', () => {
  const r = rig(onFinal(HELD), { elevationFt: () => null });
  r.fly(trackOn(11, 5, { rightFt: 200 }));
  const p = at05(r.tick());
  assert.equal(p.sensor.reason, 'NO_TDZE');
  const { plot } = p.flights[0];
  assert.equal(plot.rangeNm, 5);
  assert.ok(Math.abs(plot.azDevFt - 200) <= 1);
  for (const k of ['heightFt', 'elevDeg', 'elevDevDeg', 'elevDevFt']) assert.equal(plot[k], null, k);
});

test('other returns: airborne tracks in the volume, no id and no trail; never the worked flight; never one on the ground or outside', () => {
  const r = rig(onFinal(HELD), { airborne: (id) => (id === '30' ? false : true) });
  r.fly(trackOn(11, 5));                                   // the worked flight
  r.fly(trackOn(20, 8, { rightFt: 1500 }));                // another aircraft on the final
  r.fly(trackOn(30, 1, { heightFt: 10 }));                 // on the ground (the track view says so)
  r.fly(trackOn(40, 25));                                   // beyond 20 NM
  const p = at05(r.tick());
  assert.equal(p.others.length, 1);
  assert.deepEqual(Object.keys(p.others[0]), ['rangeNm', 'heightFt', 'elevDevDeg', 'azDeg']);
  assert.equal(p.others[0].rangeNm, 8);
  const p23 = r.sampler.pictures().find(x => x.id === 'LTAG/23');
  assert.deepEqual(p23.others, [], 'behind 23\'s antenna');
});

test('the field wind reaches the needed heading through the seam', () => {
  const r = rig(onFinal(HELD), { wind: { fromTrueDeg: 52.7, speedKt: 15 } });
  r.fly(trackOn(11, 5));
  assert.equal(at05(r.tick()).flights[0].headings.needed, 48);
});
