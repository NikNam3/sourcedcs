// The SOT's link to DCS-gRPC: what the sim domain needs from DCS, and nothing more. Ported from crc-sync's
// grpc-client.js (channel options, the time epoch rule, Eval's double-encoded json, the reconnect backoff).
//
// One connection at a time: a channel, the four service clients on it, and the event stream. The link is up while
// the channel is READY. A channel that fails, leaves READY, or is not READY within CONNECT_TIMEOUT_MS is dropped
// with everything on it, and a fresh one is opened after the backoff: 1 s doubling to 30 s, jittered to 50-100 %
// and never below 1 s. A connection that was up STABLE_MS starts the backoff over. An event stream that ends or
// fails drops the connection too: the link is never up without the stream that brings mission_start.
//
// Events, in this order on each connect: link (true), then load and time. A mission_start emits mission-start,
// then a fresh load and a time fetch. load comes from GetTheatre plus LOAD_LUA (the fingerprint fields and the weather); a failed GetTheatre gives
// a null theater and the load is asked again a poll later, a failed Eval gives null fields.
//
// THE EPOCH RULE (ADR 0129): every connect, drop and mission_start bumps the epoch, and an answer to a request
// asked under an older epoch is dropped. During a pause DCS holds the time requests and answers them all on the
// unpause, with the same epoch, which is right; one asked before a mission_start carries the old mission's time.
// So the poll asks again only once the last ask answered; a connect or mission_start asks at once (a new epoch).

import * as grpc from '@grpc/grpc-js';

import { describeError } from '../error-log.ts';
import { backoffMs, BACKOFF_CAP_MS, ctor, parseFields } from './dcs-protos.ts';
import { tokenOptions } from './dcs-token.ts';
import { LOAD_LUA, type LoadFields } from './load-lua.ts';
import { scenarioLocalMs, type TimeZero } from './scenario-time.ts';

export type DcsLinkEvents = {
  link: (up: boolean) => void;
  /** The mission's local time, as epoch ms (scenario-time.ts). */
  time: (localMs: number) => void;
  'mission-start': () => void;
  load: (theater: string | null, fields: LoadFields | null) => void;
};

export type DcsLink = {
  on<E extends keyof DcsLinkEvents>(event: E, fn: DcsLinkEvents[E]): void;
  start(): void;
  stop(): Promise<void>;
};

export type DcsLinkOptions = {
  host: string;
  /** The DCS-gRPC login token, sent with every call; null (the default) sends none. */
  token?: string | null;
  protoRoot: string;
  /** How often the scenario time is asked for. */
  pollMs?: number;
  /** Tests only: the jitter's source, in [0, 1). */
  random?: () => number;
  /** The longest reconnect wait. Only the Playwright harness lowers it, so a fake DCS started late is found soon. */
  backoffCapMs?: number;
};

const STABLE_MS = 5000;
// grpc-js opens its TCP connection with no timeout: a host that drops SYNs would otherwise hold an attempt for
// the kernel's SYN retry window.
const CONNECT_TIMEOUT_MS = 10_000;

// Keeps the HTTP/2 connection alive through a pause, as crc-sync's client does.
const CHANNEL_OPTS = {
  // A private subchannel pool: closing the channel drops its connection attempt for real.
  'grpc.use_local_subchannel_pool': 1,
  'grpc.keepalive_time_ms': 10_000,
  'grpc.keepalive_timeout_ms': 5000,
  'grpc.keepalive_permit_without_calls': 1,
  'grpc.http2.max_pings_without_data': 0,
};

type Callback<T> = (error: grpc.ServiceError | null, response?: T) => void;
type Unary<Req, Res> = (request: Req, callback: Callback<Res>) => grpc.ClientUnaryCall;
type MissionClient = grpc.Client & {
  StreamEvents: (request: object) => grpc.ClientReadableStream<{ mission_start?: object | null }>;
};
type TimerClient = grpc.Client & {
  GetTime: Unary<object, { time?: number }>;
  GetTimeZero: Unary<object, TimeZero>;
};
type WorldClient = grpc.Client & { GetTheatre: Unary<object, { theatre?: string }> };
type CustomClient = grpc.Client & { Eval: Unary<{ lua: string }, { json?: string }> };

type Connection = {
  channel: grpc.Channel;
  mission: MissionClient;
  timer: TimerClient;
  world: WorldClient;
  custom: CustomClient;
  calls: Set<grpc.ClientUnaryCall | grpc.ClientReadableStream<unknown>>;
  timers: Set<NodeJS.Timeout>;
  upAt: number | null;
};

export function createDcsLink({
  host,
  token = null,
  protoRoot,
  pollMs = 5000,
  random = Math.random,
  backoffCapMs = BACKOFF_CAP_MS,
}: DcsLinkOptions): DcsLink {
  // Loaded here, so a missing proto is a start-up error.
  const ctors = {
    mission: ctor<MissionClient>(protoRoot, 'dcs/mission/v0/mission.proto', ['dcs', 'mission', 'v0', 'MissionService']),
    timer: ctor<TimerClient>(protoRoot, 'dcs/timer/v0/timer.proto', ['dcs', 'timer', 'v0', 'TimerService']),
    world: ctor<WorldClient>(protoRoot, 'dcs/world/v0/world.proto', ['dcs', 'world', 'v0', 'WorldService']),
    custom: ctor<CustomClient>(protoRoot, 'dcs/custom/v0/custom.proto', ['dcs', 'custom', 'v0', 'CustomService']),
  };
  const listeners: { [E in keyof DcsLinkEvents]: DcsLinkEvents[E][] } = {
    link: [],
    time: [],
    'mission-start': [],
    load: [],
  };
  let conn: Connection | null = null;
  let epoch = 0;
  let retries = 0;
  let stopped = true;
  let reopenTimer: NodeJS.Timeout | null = null;
  let pollTimer: NodeJS.Timeout | null = null;
  // The epoch of the time ask still waiting for its answer, or null.
  let timeAsked: number | null = null;

  function emit<E extends keyof DcsLinkEvents>(event: E, ...args: Parameters<DcsLinkEvents[E]>): void {
    for (const fn of listeners[event]) {
      try {
        (fn as (...a: Parameters<DcsLinkEvents[E]>) => void)(...args);
      } catch (error) {
        console.error(`dcs link: a ${event} listener failed: ${describeError(error)}`);
      }
    }
  }

  function open(): void {
    const credentials = grpc.credentials.createInsecure();
    const channel = new grpc.Channel(host, credentials, CHANNEL_OPTS);
    const options = { channelOverride: channel, ...tokenOptions(token) };
    const c: Connection = {
      channel,
      mission: new ctors.mission(host, credentials, options),
      timer: new ctors.timer(host, credentials, options),
      world: new ctors.world(host, credentials, options),
      custom: new ctors.custom(host, credentials, options),
      calls: new Set(),
      timers: new Set(),
      upAt: null,
    };
    conn = c;
    later(c, CONNECT_TIMEOUT_MS, () => {
      if (c.upAt === null) drop(c);
    });
    watch(c, channel.getConnectivityState(true));
  }

  function watch(c: Connection, state: grpc.connectivityState): void {
    if (conn !== c) return;
    if (state === grpc.connectivityState.READY) {
      if (c.upAt === null) up(c);
    } else if (state === grpc.connectivityState.TRANSIENT_FAILURE || c.upAt !== null) {
      drop(c);
      return;
    }
    try {
      c.channel.watchConnectivityState(state, Infinity, (error) => {
        if (error === undefined) watch(c, c.channel.getConnectivityState(false));
      });
    } catch {
      // the channel is closed
    }
  }

  function up(c: Connection): void {
    c.upAt = Date.now();
    epoch += 1;
    emit('link', true);
    startEvents(c);
    load(c);
    fetchTime(c);
  }

  // Drops the connection and everything on it; a fresh one follows after the backoff.
  function drop(c: Connection): void {
    if (conn !== c) return;
    conn = null;
    const wasUp = c.upAt !== null;
    if (wasUp && Date.now() - (c.upAt ?? 0) >= STABLE_MS) retries = 0;
    close(c);
    epoch += 1;
    if (wasUp) emit('link', false);
    if (stopped) return;
    const wait = backoffMs(retries, random, backoffCapMs);
    reopenTimer = setTimeout(() => {
      reopenTimer = null;
      if (!stopped) open();
    }, wait);
    retries += 1;
  }

  function close(c: Connection): void {
    for (const timer of c.timers) clearTimeout(timer);
    c.timers.clear();
    for (const call of c.calls) call.cancel();
    c.calls.clear();
    c.channel.close();
  }

  function later(c: Connection, ms: number, fn: () => void): void {
    const timer = setTimeout(() => {
      c.timers.delete(timer);
      fn();
    }, ms);
    c.timers.add(timer);
  }

  function startEvents(c: Connection): void {
    const stream = c.mission.StreamEvents({});
    c.calls.add(stream);
    stream.on('data', (event: { mission_start?: object | null }) => {
      if (conn !== c || event.mission_start == null) return;
      epoch += 1;
      emit('mission-start');
      load(c);
      fetchTime(c);
    });
    const ended = (): void => {
      c.calls.delete(stream);
      drop(c);
    };
    stream.on('error', ended);
    stream.on('end', ended);
  }

  // One unary call, tracked so a drop cancels it. Its answer counts only on the same connection and epoch.
  function ask<Res>(c: Connection, call: (callback: Callback<Res>) => grpc.ClientUnaryCall): Promise<Res | null> {
    const asked = epoch;
    return new Promise((resolve) => {
      const pending = call((error, response) => {
        c.calls.delete(pending);
        resolve(error === null && response !== undefined && conn === c && asked === epoch ? response : null);
      });
      c.calls.add(pending);
    });
  }

  // DCS holds time asks through a pause, which can last hours: one pending ask per epoch, not one per poll.
  function fetchTime(c: Connection): void {
    if (timeAsked === epoch) return;
    const asked = epoch;
    timeAsked = asked;
    void askTime(c).then((localMs) => {
      if (timeAsked === asked) timeAsked = null;
      if (localMs !== null) emit('time', localMs);
    });
  }

  async function askTime(c: Connection): Promise<number | null> {
    const asked = epoch;
    const zero = await ask<TimeZero>(c, (cb) => c.timer.GetTimeZero({}, cb));
    // A mission_start or a reconnect in between: the start is the old mission's.
    if (zero === null || asked !== epoch) return null;
    const elapsed = await ask<{ time?: number }>(c, (cb) => c.timer.GetTime({}, cb));
    return elapsed === null ? null : scenarioLocalMs(zero, elapsed.time);
  }

  function load(c: Connection): void {
    const asked = epoch;
    void Promise.all([
      ask<{ theatre?: string }>(c, (cb) => c.world.GetTheatre({}, cb)),
      ask<{ json?: string }>(c, (cb) => c.custom.Eval({ lua: LOAD_LUA }, cb)),
    ]).then(([theatre, evaluated]) => {
      // A load asked before a mission_start or a reconnect is the old one's: a fresh load is already on its way.
      if (conn !== c || asked !== epoch) return;
      const theater = theatre?.theatre === undefined || theatre.theatre === '' ? null : theatre.theatre;
      emit('load', theater, parseFields(evaluated?.json));
      if (theater === null) {
        later(c, pollMs, () => {
          if (asked === epoch) load(c);
        });
      }
    });
  }

  return {
    on(event, fn) {
      listeners[event].push(fn);
    },
    start() {
      if (!stopped) return;
      stopped = false;
      open();
      pollTimer = setInterval(() => {
        if (conn !== null && conn.upAt !== null) fetchTime(conn);
      }, pollMs);
    },
    stop() {
      stopped = true;
      if (reopenTimer !== null) clearTimeout(reopenTimer);
      if (pollTimer !== null) clearInterval(pollTimer);
      reopenTimer = pollTimer = null;
      const c = conn;
      conn = null;
      if (c !== null) close(c);
      return Promise.resolve();
    },
  };
}
