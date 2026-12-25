// What a run's numbers mean: `[{ name, ok, says }]`, ok null when the run is too short to judge.
import { growth, slowdown, steady } from './trend.mjs';

export const LIMITS = Object.freeze({
  warmupMin: 60,        // the sky, the undo windows and the replay cache are full by then
  judgedMin: 60,        // of steady running, at least, before a trend is judged
  heapMbPerHour: 2,
  worldKbPerHour: 100,
  slowerTimes: 1.5,     // a ticker's processor time per strip in the last third against the first
  slowerMs: 1,          // and by at least this much
});

const kb = (bytes) => Math.round(bytes / 1024);

function trends(result, limits) {
  const samples = steady(result.samples, limits.warmupMin);
  if (samples.length < 3 || samples.at(-1).minute - samples[0].minute < limits.judgedMin) {
    const says = `not judged: needs ${limits.warmupMin + limits.judgedMin} minutes or more`;
    return ['memory', 'world file', 'speed'].map(name => ({ name, ok: null, says }));
  }
  const heap = growth(samples, s => s.heapMb);
  const file = growth(samples, s => s.bytes['flight-world.json']);
  const slower = slowdown(samples).filter(t => t.to > t.from * limits.slowerTimes && t.to - t.from > limits.slowerMs);
  const [slowest] = slowdown(samples);
  return [
    { name: 'memory', ok: heap.perHour <= limits.heapMbPerHour, says: `${heap.from.toFixed(1)} to ${heap.to.toFixed(1)} MB, ${heap.perHour.toFixed(2)} MB an hour (limit ${limits.heapMbPerHour})` },
    { name: 'world file', ok: file.perHour / 1024 <= limits.worldKbPerHour, says: `${kb(file.from)} to ${kb(file.to)} KB, ${kb(file.perHour)} KB an hour (limit ${limits.worldKbPerHour})` },
    { name: 'speed', ok: slower.length === 0, says: slower.length ? slower.map(t => `${t.name} ${t.from.toFixed(1)} to ${t.to.toFixed(1)} ms`).join(', ') : `no ticker slowed; the longest, ${slowest.name}, ${slowest.from.toFixed(1)} to ${slowest.to.toFixed(1)} ms` },
  ];
}

export function verdict(result, limits = LIMITS) {
  const of = (check) => result.problems.filter(p => p.check === check);
  const checkOf = (name, check, good) => ({ name, ok: of(check).length === 0, says: of(check).length ? `minute ${of(check)[0].minute}: ${of(check)[0].what}` : good });
  const errors = Object.entries(result.logged).filter(([key]) => key.startsWith('ERROR'));
  const busy = result.checked.clients > 0 && result.checked.bindings > 0 && result.sorties > 0 && (result.counts.typed ?? 0) > 0 && (result.contacts.APPROACH ?? 0) > 0;
  return [
    { name: 'the run', ok: busy, says: `${result.sorties} sorties, ${result.counts.typed ?? 0} entries typed, ${result.checked.clients} client checks, ${result.resyncs} resyncs` },
    checkOf('clients in step', 'clients', 'every client showed what the server has'),
    checkOf('right aircraft', 'bindings', 'every strip was on its own aircraft'),
    checkOf('restart', 'restart', 'the flight world came back as it was'),
    { name: 'no errors', ok: errors.length === 0, says: errors.length ? `${errors[0][0]} (${errors[0][1].count} times)` : 'no error in the log' },
    ...trends(result, limits),
  ];
}

export const passed = (lines) => lines.every(l => l.ok !== false);
