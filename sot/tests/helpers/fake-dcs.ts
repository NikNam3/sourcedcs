// A DCS-gRPC stand-in on 127.0.0.1, port chosen by the system: just what the SOT's DCS link calls.
//   GetTheatre                the theater (settable);
//   GetTimeZero, GetTime      when the mission started and the seconds since (settable: setTime starts it at 00:00 of that
//                             day); silence() holds every GetTime answer, as DCS does in a pause;
//   StreamEvents              missionStart() pushes a mission_start to every open stream;
//   CustomService.Eval        the load fields (the fingerprint's and the weather, settable), double-encoded as DCS-gRPC
//                             answers net.lua2json.

import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import * as grpc from '@grpc/grpc-js';
import * as protoLoader from '@grpc/proto-loader';

export const PROTO_ROOT = fileURLToPath(new URL('../../../dcs-grpc-protos', import.meta.url));

type Fields = { sortie?: unknown; date?: unknown; start_time?: unknown; weather?: unknown };
type TimeCallback = grpc.sendUnaryData<{ time: number }>;
// Seconds since 00:00 of the datetime's day.
const secondsOf = (datetime: string): number => (Date.parse(datetime) % 86_400_000) / 1000;

export type FakeDcs = {
  host: string;
  setTheater(name: string): void;
  setTime(datetime: string): void;
  /** The mission goes on this long, over midnight too. */
  runOn(seconds: number): void;
  setFields(fields: Fields): void;
  /** Holds every time answer until speak() or answerHeld(). */
  silence(): void;
  /** Answers every held request with the current time, and stops holding. */
  speak(): void;
  /** Answers the first n held requests with this datetime; the rest stay held. */
  answerHeld(n: number, datetime: string): void;
  held(): number;
  timeRequests(): number;
  /** The X-API-Key each method's last call carried, by method name; null without one. */
  tokens: ReadonlyMap<string, string | null>;
  missionStart(): void;
  streams(): number;
  stop(): Promise<void>;
};

type ServiceCtor = { service: grpc.ServiceDefinition };

function service(file: string, path: string[]): ServiceCtor {
  const def = protoLoader.loadSync(join(PROTO_ROOT, file), { keepCase: true, includeDirs: [PROTO_ROOT] });
  let node: unknown = grpc.loadPackageDefinition(def);
  for (const key of path) node = (node as Record<string, unknown>)[key];
  return node as ServiceCtor;
}

export async function startFakeDcs(opts: { theater?: string; time?: string; fields?: Fields } = {}): Promise<FakeDcs> {
  let theater = opts.theater ?? 'Syria';
  let time = opts.time ?? '2016-06-21T02:40:07Z';
  let fields: Fields = opts.fields ?? { sortie: 'Op One', date: { Year: 2016, Month: 6, Day: 21 }, start_time: 9000 };
  let ranOn = 0;
  let silent = false;
  let requests = 0;
  const held: TimeCallback[] = [];
  const tokens = new Map<string, string | null>();
  const note = (method: string, call: { metadata: grpc.Metadata }): void => {
    tokens.set(method, call.metadata.get('x-api-key')[0]?.toString() ?? null);
  };
  const streams = new Set<grpc.ServerWritableStream<unknown, unknown>>();

  const server = new grpc.Server();
  server.addService(service('dcs/world/v0/world.proto', ['dcs', 'world', 'v0', 'WorldService']).service, {
    GetTheatre: (call: grpc.ServerUnaryCall<unknown, unknown>, cb: grpc.sendUnaryData<{ theatre: string }>) => {
      note('GetTheatre', call);
      cb(null, { theatre: theater });
    },
  });
  server.addService(service('dcs/mission/v0/mission.proto', ['dcs', 'mission', 'v0', 'MissionService']).service, {
    StreamEvents: (call: grpc.ServerWritableStream<unknown, unknown>) => {
      note('StreamEvents', call);
      streams.add(call);
      const drop = (): void => {
        streams.delete(call);
      };
      call.on('cancelled', drop);
      call.on('close', drop);
      call.on('error', drop);
    },
  });
  server.addService(service('dcs/custom/v0/custom.proto', ['dcs', 'custom', 'v0', 'CustomService']).service, {
    Eval: (call: grpc.ServerUnaryCall<unknown, unknown>, cb: grpc.sendUnaryData<{ json: string }>) => {
      note('Eval', call);
      cb(null, { json: JSON.stringify(JSON.stringify(fields)) });
    },
  });
  server.addService(service('dcs/timer/v0/timer.proto', ['dcs', 'timer', 'v0', 'TimerService']).service, {
    GetTime: (call: grpc.ServerUnaryCall<unknown, unknown>, cb: TimeCallback) => {
      note('GetTime', call);
      requests += 1;
      if (silent) held.push(cb);
      else cb(null, { time: secondsOf(time) + ranOn });
    },
    GetTimeZero: (call: grpc.ServerUnaryCall<unknown, unknown>, cb: grpc.sendUnaryData<object>) => {
      note('GetTimeZero', call);
      const day = new Date(time);
      cb(null, { time: 0, day: day.getUTCDate(), month: day.getUTCMonth() + 1, year: day.getUTCFullYear() });
    },
  });
  const port = await new Promise<number>((resolve, reject) => {
    server.bindAsync('127.0.0.1:0', grpc.ServerCredentials.createInsecure(), (error, bound) => {
      if (error === null) resolve(bound);
      else reject(error);
    });
  });

  return {
    host: `127.0.0.1:${String(port)}`,
    setTheater(name) {
      theater = name;
    },
    setTime(datetime) {
      time = datetime;
      ranOn = 0;
    },
    runOn(seconds) {
      ranOn += seconds;
    },
    setFields(next) {
      fields = next;
    },
    silence() {
      silent = true;
    },
    speak() {
      silent = false;
      for (const cb of held.splice(0)) cb(null, { time: secondsOf(time) + ranOn });
    },
    answerHeld(n, datetime) {
      for (const cb of held.splice(0, n)) cb(null, { time: secondsOf(datetime) });
    },
    held: () => held.length,
    timeRequests: () => requests,
    tokens,
    missionStart() {
      for (const call of streams) call.write({ time: 0, mission_start: {} });
    },
    streams: () => streams.size,
    stop: () =>
      new Promise<void>((resolve) => {
        for (const cb of held.splice(0)) cb({ code: grpc.status.UNAVAILABLE, details: 'stopped' });
        for (const call of streams) call.end();
        server.forceShutdown();
        resolve();
      }),
  };
}
