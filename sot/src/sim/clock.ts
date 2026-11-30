// The sim clock: in-game Zulu and local time from DCS, answered as `sim.time` (DES-SSOT §6). Ported from
// crc-sync's mission-clock.js (ADR 0079, 0129), without its fallbacks: where crc-sync answered the wall clock or
// read an unlisted theater as Zulu, the SOT answers NONE with a reason.
//
// Between samples the clock advances at real rate on the monotonic clock. Every sample simply resyncs, so time
// acceleration shows as a step forward.
//
// A PAUSE (ADR 0129) silences DCS-gRPC: the link stays up but no time answer comes back until the unpause. While
// the link is up and the last sample is older than holdAfterMs, the clock HOLDS at the sample plus holdAfterMs.
// That is where it had already got to, so entering the hold never steps it back. On the unpause the next sample
// steps it back by at most holdAfterMs. A mission start or a reconnect forgets the sample: it belonged to the
// mission before.

import { none, ok, type Answer } from '../answer.ts';
import { parseScenarioLocalMs } from './scenario-time.ts';

export type SimTime = { zuluMs: number; localMs: number; theater: string; state: 'RUNNING' | 'PAUSED' };

export type SimClock = {
  /** The DCS-gRPC link state. Coming up after being down forgets the sample. */
  setLink(up: boolean): void;
  /** The theater the mission is on (GetTheatre), null when not known. */
  setTheater(name: string | null): void;
  /** One GetScenarioCurrentTime answer. False when the string is unreadable (the previous sample stands). */
  sample(datetime: string): boolean;
  /** Drops the sample (a mission start, a reconnect). */
  forget(): void;
  answer(): Answer<SimTime>;
  /** The OK answer's zuluMs, or null. */
  zuluNow(): number | null;
};

export type SimClockDeps = {
  /** local = Z + offset, per theater (the theaters domain, offsets.ts). Read at every answer, so a change made
   *  through the API applies from the next answer on. */
  offsets: () => ReadonlyMap<string, number>;
  /** Monotonic ms, for the age of a sample. */
  monoNow: () => number;
  /** Epoch ms, only for asOf. */
  wallNow: () => number;
  /** With the link up, a sample older than this means paused: hold. Two missed 5 s polls and slack. */
  holdAfterMs?: number;
  /** With the link down, a sample older than this no longer counts: DCS is gone. Six missed polls. */
  staleMs?: number;
};

const HOUR_MS = 3_600_000;

export function createSimClock({
  offsets,
  monoNow,
  wallNow,
  holdAfterMs = 12_000,
  staleMs = 30_000,
}: SimClockDeps): SimClock {
  const holdMs = Math.min(holdAfterMs, staleMs);
  let linkUp = false;
  let theater: string | null = null;
  let last: { localMs: number; monoAt: number } | null = null;

  function forget(): void {
    last = null;
  }

  function answer(): Answer<SimTime> {
    const age = last === null ? null : monoNow() - last.monoAt;
    if (!linkUp && (age === null || age > staleMs)) return none('NO_DCS');
    if (theater === null || last === null || age === null) return none('NO_SAMPLE');
    const offset = offsets().get(theater);
    if (offset === undefined) return none('UNKNOWN_THEATER');
    const paused = linkUp && age > holdMs;
    // Whole milliseconds, like every epoch-ms time the apps keep (the monotonic clock has fractions).
    const localMs = Math.round(last.localMs + (paused ? holdMs : age));
    return ok(
      { zuluMs: localMs - offset * HOUR_MS, localMs, theater, state: paused ? 'PAUSED' : 'RUNNING' },
      new Date(wallNow()),
    );
  }

  return {
    setLink(up) {
      if (up && !linkUp) forget();
      linkUp = up;
    },
    setTheater(name) {
      theater = name === '' ? null : name;
    },
    sample(datetime) {
      const localMs = parseScenarioLocalMs(datetime);
      if (localMs === null) return false;
      last = { localMs, monoAt: monoNow() };
      return true;
    },
    forget,
    answer,
    zuluNow() {
      const current = answer();
      return current.state === 'OK' ? current.value.zuluMs : null;
    },
  };
}
