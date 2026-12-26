// A day of arrivals at two fields in fast motion (docs/superpowers/specs/2026-12-25-ifr-arrivals-design.md §13): people sign on and off at random and only take
// what they are offered. No flight is left without a controller, no strip and no aircraft stays.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { arrivalsKit } from './helpers/arrivals-kit.mjs';
import { seeded } from './helpers/traffic-kit.mjs';

const HOUR = 3600;
const STEP_S = 5;
const MOST_AGE_H = 4;

for (const [what, posns] of [['nobody on', []], ['people on and off', ['CTR_MID', 'CTR_EAST', 'QAP', 'QLC', 'RAP', 'RLC']]]) {
  test(`24 hours, ${what}`, async () => {
    const k = arrivalsKit({ perHour: { QQQQ: 3, RRRR: 3 }, stepS: STEP_S, seed: 8 });
    const random = seeded(9);
    const on = new Set();
    const since = new Map();
    const alone = new Map(); // since when nobody but the automation has it, where a person had it
    const landed = new Set();
    const mine = () => k.active().filter(f => on.has(f.facts.control.values.holder) || on.has(f.facts.frequency.values.position) || on.has(k.offer(f.id)?.to));
    function people() {
      for (const pos of posns) {
        if (random() > 1 / 40) continue;
        if (on.delete(pos)) k.signOff(pos); else { on.add(pos); k.signOn(pos); }
      }
      for (const f of mine()) {
        const offer = k.offer(f.id);
        if (offer && on.has(offer.to)) k.answer(offer.to, offer.id, 'grant');
        const { state, values } = k.record(f.id).facts.frequency;
        if (state === 'SENT' && on.has(values.position)) k.type(values.position, f.id, 'CI');
      }
    }
    let s = 0;
    const step = () => {
      s += STEP_S;
      if (s % 60 !== 0) return false;
      people();
      for (const f of k.active()) {
        if (!since.has(f.id)) since.set(f.id, s);
        if (f.facts.surface.state === 'LANDED') landed.add(f.id);
        const isHumans = on.has(f.facts.control.values.holder); // who does nothing may keep it
        if (isHumans) alone.set(f.id, s);
        assert.ok(s - (alone.get(f.id) ?? since.get(f.id)) < MOST_AGE_H * HOUR, `${f.callsign}: ${JSON.stringify([k.typed(f.id).slice(-8), f.facts.control.values.holder, f.facts.lateral.state, f.facts.frequency.state, k.aircraft(f.id), k.dcs.aircraft.get(`CRC-${f.id}`)])}`);
      }
      return false;
    };
    await k.run(24 * HOUR, step);
    for (const pos of on) k.signOff(pos);
    on.clear();
    posns.length = 0;
    const last = new Set(k.active().map(f => f.id));
    const isOver = await k.run(MOST_AGE_H * HOUR, () => { step(); return ![...last].some(id => k.record(id)?.life.state === 'ACTIVE'); });
    assert.ok(isOver, 'the last of them');
    assert.ok(since.size > (what === 'nobody on' ? 100 : 30), String(since.size)); // whom nobody works keeps its place, and no other is made for it
    const over = [...since.keys()].filter(id => k.record(id)?.life.state !== 'ACTIVE'); // the others are still on their way
    const down = over.filter(id => landed.has(id));
    assert.ok(down.length / over.length > (what === 'nobody on' ? 0.98 : 0.6), `${down.length} of ${over.length} landed`);
    assert.deepEqual([...new Set(k.refused().map(([hat, , text, why]) => `${hat} ${text} ${why}`))], []);
  });
}
