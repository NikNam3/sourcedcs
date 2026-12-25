// Faults put in on purpose, one per detector: a soak that cannot fail proves nothing (selfcheck.mjs).
//   deaf      a client misses a change and never asks for it
//   misbind   a strip is bound to another strip's aircraft
//   forget    the flight world file loses a strip while the server is down
//   leak      memory that is never given back
//   slow      a ticker that takes longer the longer the server runs
//   throws    a flight message that throws inside the server
import fs from 'node:fs';
import { cpuMs } from './clock.mjs';

const LEAK_PER_S = 20000; // bytes
const DEAF_FROM_S = 300;
/** Milliseconds a run takes longer after `age` seconds: faster than strips gather in a short run. */
const slowerBy = (age) => Math.min(100, 60 * (age / 1200) ** 2);

const everySecond = {
  deaf({ crew, age }) { const [, tower] = crew.clients; tower.deaf = true; if (age === DEAF_FROM_S) tower.loseNext = true; },
  misbind({ world }) {
    const { store } = world.app.flight;
    const bound = Object.values(store.world().flights).filter(f => f.life.state === 'ACTIVE' && f.bindings.track !== undefined);
    if (bound.length > 1) store.bind(bound[0].id, { track: bound[1].bindings.track, byHand: true });
  },
  leak({ kept }) { kept.push(Array.from({ length: LEAK_PER_S / 8 }, Math.random)); },
  throws({ world }) { world.app.flight.commands.view = () => { throw new Error('put in by the soak'); }; },
};

export const FAULTS = Object.freeze(['deaf', 'misbind', 'forget', 'leak', 'slow', 'throws']);

export function createFault(name, { world, crew }) {
  if (name !== null && !FAULTS.includes(name)) throw new Error(`no such fault: ${name} (${FAULTS.join(', ')})`);
  const kept = [];
  let age = 0;
  if (name === 'slow') {
    const { timed } = world.timings;
    world.timings.timed = (ticker, fn) => timed(ticker, () => {
      const until = cpuMs() + (ticker === 'flight-recheck' ? slowerBy(age) : 0);
      while (cpuMs() < until); // busy on purpose
      return fn();
    });
  }
  return {
    second() { age += 1; everySecond[name]?.({ world, crew, kept, age }); },
    whileDown() {
      if (name !== 'forget') return;
      const file = world.file('flight-world.json');
      const saved = JSON.parse(fs.readFileSync(file, 'utf8'));
      const gone = saved.records.find(r => r.kind === 'flight');
      const about = (x) => JSON.stringify(x).includes(`"${gone.id}"`);
      const without = Object.fromEntries(['relations', 'requests', 'items'].map(k => [k, saved[k].filter(x => !about(x))]));
      const { [gone.id]: _floor, ...undoFloors } = saved.undoFloors;
      const views = Object.fromEntries(Object.entries(saved.views).map(([f, v]) => [f, Object.fromEntries(Object.entries(v).filter(([id]) => id !== gone.id))]));
      fs.writeFileSync(file, JSON.stringify({ ...saved, ...without, undoFloors, views, records: saved.records.filter(r => r !== gone) }));
    },
  };
}
