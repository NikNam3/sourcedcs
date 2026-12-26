// One soak run: the server, its traffic and its controllers for some hours, the checks every minute, a sample every few, and
// at the end a restart on the same files.
import { START } from '../../tests/helpers/centers-kit.mjs';
import { createClock, realMs } from './clock.mjs';
import { createRandom } from './random.mjs';
import { createWorld } from './world.mjs';
import { createSorties } from './sorties.mjs';
import { createCrew } from './crew.mjs';
import { createChecks, worldText } from './checks.mjs';
import { createFault } from './faults.mjs';
import { median } from './trend.mjs';

const CHECK_S = 60;
const AFTER_RESTART_S = 300;
const FILES = ['flight-world.json', 'efsp-stores.json', 'traffic-flights.json', 'collab-overlay.json', 'flight-history.jsonl', 'flight-ended.jsonl'];
const MB = 1024 * 1024;
const PROBLEMS_KEPT = 50;

export const DEFAULTS = Object.freeze({ minutes: 240, seed: 1, flights: 12, sortieEveryMin: 4, sortieMin: 25, sampleMin: 5, realtime: false, fault: null });

/** @param {Partial<typeof DEFAULTS>} options @param {(line: string) => void} [say] progress */
export async function soak(options = {}, say = () => {}) {
  const o = { ...DEFAULTS, ...options };
  const startedReal = realMs();
  const clock = createClock({ start: START, realtime: o.realtime });
  const random = createRandom(o.seed);
  const world = createWorld({ flights: o.flights, random: random.next });
  const samples = [];
  const problems = [];
  let problemCount = 0;
  try {
    world.start();
    await clock.pass(1000);
    const sorties = createSorties({ world, random, everyMin: o.sortieEveryMin, flyMin: o.sortieMin });
    const crew = await createCrew({ world, random, sorties });
    const checks = await createChecks({ world, crew, sorties });
    const fault = createFault(o.fault, { world, crew });
    crew.arrive();

    function note(found) {
      for (const [check, what] of found) {
        problemCount += 1;
        if (!problems.some(p => p.check === check)) say(`${String(Math.round(clock.minutes())).padStart(4)} min  ${check}: ${what}`);
        if (problems.length < PROBLEMS_KEPT) problems.push({ minute: Math.round(clock.minutes()), check, what });
      }
    }

    function sample() {
      globalThis.gc?.();
      const { store } = world.app.flight;
      const { flights, relations, requests } = store.world();
      samples.push({
        minute: Math.round(clock.minutes()), heapMb: process.memoryUsage().heapUsed / MB,
        flights: Object.keys(flights).length, active: Object.values(flights).filter(f => f.life.state === 'ACTIVE').length,
        relations: Object.keys(relations).length, requests: Object.keys(requests).length, tracks: world.app.trackStore.getAll().length,
        orphans: crew.orphans(), bytes: Object.fromEntries(FILES.map(f => [f, world.sizeOf(f)])),
        tickMs: Object.fromEntries([...world.timings.take()].map(([name, ms]) => [name, median(ms)])),
      });
      const s = samples.at(-1);
      say(`${String(s.minute).padStart(4)} min  heap ${s.heapMb.toFixed(1)} MB  strips ${s.active}  tracks ${s.tracks}  world file ${Math.round(s.bytes['flight-world.json'] / 1024)} KB  problems ${problemCount}`);
    }

    async function run(seconds) {
      for (let round = 1; round <= seconds; round++) {
        crew.second(round);
        fault.second();
        await clock.pass(1000);
        if (round % CHECK_S === 0) note(checks.now());
        if (round % (o.sampleMin * 60) === 0) sample();
      }
    }

    await run(o.minutes * 60);

    crew.leave();
    const before = worldText(world.app);
    world.stop();
    fault.whileDown();
    world.start();
    const after = worldText(world.app);
    note(Object.keys(before).filter(k => before[k] !== after[k]).map(k => ['restart', `${k} are not what they were before it`]));
    await clock.pass(1000);
    crew.arrive();
    const steadySamples = samples.length;
    await run(AFTER_RESTART_S);
    samples.length = steadySamples; // two servers' leftovers in one process: not judged

    const refusals = {};
    for (const c of crew.clients) for (const [code, n] of c.refusals) refusals[code] = (refusals[code] ?? 0) + n;
    return { options: o, realS: (realMs() - startedReal) / 1000, samples, problems, problemCount, checked: checks.checked, counts: crew.counts,
      sorties: sorties.flown, resyncs: crew.clients.reduce((n, c) => n + c.resyncs, 0),
      contacts: Object.fromEntries(crew.clients.map(c => [c.name, c.contacts])), refusals, logged: Object.fromEntries(world.logged) };
  } finally {
    world.app?.stop();
    world.remove();
    clock.stop();
  }
}
