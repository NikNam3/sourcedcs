// The weather service's loop: read what the SOT holds, work out plan, forecast and package, and send what changed. It
// runs at start-up, every minute (a new day, the next issue of the forecast) and when a request, a start or DCS's weather
// changes. It keeps nothing itself. When the SOT cannot be reached it does nothing at all: a plan made on an old answer
// could undo an admin's change.

import { randomInt } from 'node:crypto';

import type { Known, SotClient } from 'sot-client';

import { makeForecast } from './forecast.ts';
import { makePackage } from './package.ts';
import { makePlan } from './plan.ts';
import { PLACE } from './time.ts';
import type { Forecast, Plan, Preset, Request, SimWeather, Start } from './types.ts';

const EVERY_MS = 60_000;
const TOPICS = ['weather.request', 'weather.start', 'weather.cloud-presets', 'sim.weather'];

type SimTime = { zuluMs: number; theater: string };
export type Log = { info(text: string): void; error(text: string): void };
export type ServiceDeps = {
  sot: SotClient;
  restartHourZ: number;
  log: Log;
  now?: () => number;
  newSeed?: () => number;
};

/** The answer's value, or null when the SOT has none; an old answer or no answer is an error. */
function fresh<T>(topic: string, known: Known<T>): { value: T; asOf: number } | null {
  if (known.old === true) throw new Error(`${topic}: the SOT cannot be reached`);
  if (known.state === 'OK') return { value: known.value, asOf: Date.parse(known.asOf) };
  if (
    ['UNREACHABLE', 'UNAUTHORIZED', 'FORBIDDEN', 'NOT_CONFIGURED', 'BAD_RESPONSE', 'UNKNOWN_ITEM'].includes(
      known.reason,
    )
  ) {
    throw new Error(`${topic}: ${known.reason}`);
  }
  return null;
}

const canonical = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(canonical);
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value).filter(([key]) => key !== 'sky'); // the SOT's own, never sent
  return Object.fromEntries(entries.sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, one]) => [key, canonical(one)]));
};
const same = (a: unknown, b: unknown): boolean => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));

export function createWeatherService({
  sot,
  restartHourZ,
  log,
  now = () => Date.now(),
  newSeed = () => randomInt(2 ** 32),
}: ServiceDeps) {
  // eslint-disable-next-line @typescript-eslint/no-unnecessary-type-parameters -- the caller names what the item holds, as sot.get
  const read = async <T>(domain: string, item: string): Promise<{ value: T; asOf: number } | null> =>
    fresh(`${domain}.${item}`, await sot.get<T>(domain, item));

  async function send(item: string, stored: unknown, value: unknown): Promise<void> {
    if (same(stored, value)) return;
    const sent = await sot.send('weather', item, { op: 'set', value: canonical(value) });
    if (!sent.ok) throw new Error(`weather.${item}: ${String(sent.status)} ${sent.error} ${sent.detail ?? ''}`);
    log.info(`sent weather.${item}`);
  }

  async function runOnce(): Promise<void> {
    const [presets, request, start, plan, forecast, pack, sim, time] = await Promise.all([
      read<{ key: string; record: Preset }[]>('weather', 'cloud-presets'),
      read<Request>('weather', 'request'),
      read<Start>('weather', 'start'),
      read<Plan>('weather', 'plan'),
      read<Forecast>('weather', 'forecast'),
      read<unknown>('weather', 'package'),
      read<SimWeather>('sim', 'weather'),
      read<SimTime>('sim', 'time'),
    ]);
    const nowMs = now();
    const known = new Map((presets?.value ?? []).map(({ key, record }) => [key, record]));
    if (known.size === 0) throw new Error('weather.cloud-presets holds no preset');
    const next = makePlan({
      nowMs,
      restartHourZ,
      stored: plan?.value ?? null,
      request: request?.value ?? null,
      start: start?.value ?? null,
      sim: sim === null ? null : { weather: sim.value, readAt: sim.asOf },
      presets: known,
      newSeed,
    });
    // The package goes first: it is what the next start needs.
    await send('package', pack?.value, makePackage(next, nowMs));
    await send('plan', plan?.value, next);
    await send(
      'forecast',
      forecast?.value,
      makeForecast({
        nowMs,
        plan: next,
        start: start?.value ?? null,
        measuredOffsetMs: time === null ? null : time.value.zuluMs - time.asOf,
        theaterPlanned: time === null || time.value.theater === PLACE.theater,
        previous: forecast?.value ?? null,
        presets: known,
      }),
    );
  }

  let current: Promise<void> | null = null;
  let again = false;
  let lastError = '';
  /** One run at a time; a cue during a run gives one more after it. */
  function run(): Promise<void> {
    again = true;
    current ??= (async () => {
      while (again) {
        again = false;
        try {
          await runOnce();
          if (lastError !== '') log.info('working again');
          lastError = '';
        } catch (error) {
          const text = error instanceof Error ? error.message : String(error);
          if (text !== lastError) log.error(text);
          lastError = text;
        }
      }
      current = null;
    })();
    return current;
  }

  return {
    run,
    start(): { stop(): void } {
      const cue = (): void => void run();
      const subscription = sot.subscribe(TOPICS, { onChange: cue, onResync: cue });
      const timer = setInterval(cue, EVERY_MS);
      cue();
      return {
        stop() {
          clearInterval(timer);
          subscription.close();
        },
      };
    },
  };
}
