// The DCS machine's script (tools/dcs-host/prepare-mission.ps1) on this service's own package: the mission it writes is
// read back with the SOT's parser. It needs PowerShell (`pwsh`, or its path in PWSH): GitHub's runners have it, elsewhere
// the test is skipped without it. No DCS and no real folder is touched.

import assert from 'node:assert/strict';
import { execFile, execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import { type MissionWeather, parseMissionWeather } from '../../sot/src/sim/weather/mission-weather.ts';
import { readLuaAssignment } from '../../sot/tools/cloud-presets/lua-table.ts';
import { makePackage } from '../src/package.ts';
import { dayFor, makePlan } from '../src/plan.ts';
import type { Plan, Request } from '../src/types.ts';
import { PRESETS } from './helpers.ts';

const SCRIPT = fileURLToPath(new URL('../../tools/dcs-host/prepare-mission.ps1', import.meta.url));
const pwsh = process.env.PWSH ?? 'pwsh';
const hasPwsh = ((): boolean => {
  try {
    execFileSync(pwsh, ['-NoProfile', '-Command', 'exit 0']);
    return true;
  } catch {
    return false;
  }
})();
const at = (text: string): number => Date.parse(text);
const run = promisify(execFile);

// What could fool the script: our keys inside texts, comments and inner tables.
const MISSION = `mission = 
{
	["triggers"] = 
	{
		["text"] = "say \\"[\\"weather\\"] = {\\" -- not a comment }",
		["weather"] = { ["inner"] = 1, },
	}, -- end of ["triggers"] { "
	["date"] = 
	{
		["Day"] = 27,
		["Year"] = 2026,
		["Month"] = 8,
	}, -- end of ["date"]
	["theatre"] = "THEATER",
	["weather"] = 
	{
		["name"] = "old",
	}, -- end of ["weather"]
	["groups"] = { ["start_time"] = 5, ["name"] = "Adana \u00e9", },
	["start_time"] = 28800,
} -- end of mission
`;
const SETTINGS = `cfg = 
{
	["description"] = "",
	["missionList"] = 
	{
		[1] = "C:\\\\Missions\\\\old.miz",
	}, -- end of ["missionList"]
	["port"] = 10308,
	["listStartIndex"] = 2,
} -- end of cfg
`;
const zip = (script: string, ...args: string[]): Buffer => execFileSync('python3', ['-I', '-c', script, ...args]);
const PACK = `import sys,zipfile
z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED); z.writestr('mission',sys.argv[2]); z.writestr('options','options = {}'); z.close()`;
const UNPACK = `import sys,zipfile
sys.stdout.buffer.write(zipfile.ZipFile(sys.argv[1]).read(sys.argv[2]))`;

type Report = { at: number; date: string | null; requestId: string | null; requestAt: number | null; mode: string };
type State = { report: Report | null };

async function withHost(fn: (host: Host) => Promise<void>, theater = 'Syria'): Promise<void> {
  const root = mkdtempSync(join(tmpdir(), 'dcs-host-'));
  const answer = { body: '', reports: [] as Report[], tokens: new Set<string | undefined>() };
  const server = createServer((req, res) => {
    answer.tokens.add(req.headers.authorization);
    let body = '';
    req.on('data', (chunk: Buffer) => (body += chunk.toString()));
    req.on('end', () => {
      if (req.method === 'POST') answer.reports.push(JSON.parse(body) as Report);
      res.setHeader('Content-Type', 'application/json');
      res.end(req.method === 'POST' ? '{}' : answer.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  try {
    await fn(new Host(root, port, answer, theater));
  } finally {
    server.closeAllConnections();
    server.close();
    rmSync(root, { recursive: true });
  }
}

class Host {
  readonly root: string;
  readonly port: number;
  readonly answer: { body: string; reports: Report[]; tokens: Set<string | undefined> };
  readonly template: string;
  readonly settings: string;

  constructor(root: string, port: number, answer: Host['answer'], theater: string) {
    this.root = root;
    this.port = port;
    this.answer = answer;
    this.template = join(root, 'saved/Missions/Template/SOURCE v1.miz');
    this.settings = join(root, 'saved/Config/serverSettings.lua');
    for (const dir of ['data', 'saved/Config', 'saved/Missions/Template'])
      mkdirSync(join(root, dir), { recursive: true });
    zip(PACK, this.template, MISSION.replace('THEATER', theater));
    writeFileSync(this.settings, SETTINGS);
    writeFileSync(join(root, 'data/dcs-host-token.txt'), 'secret\r\n');
  }

  async start(now: string, { online = true, args = [] as string[] } = {}): Promise<void> {
    const url = `http://127.0.0.1:${String(online ? this.port : 1)}`;
    const params = ['-Saved', join(this.root, 'saved'), '-Data', join(this.root, 'data'), '-Url', url];
    const when = ['-NowS', String(at(now) / 1000), '-FetchSeconds', '1'];
    await run(pwsh, ['-NoProfile', '-File', SCRIPT, ...params, ...when, ...args]);
  }

  get today(): string {
    return join(this.root, 'saved/Missions/Today/SOURCE_today.miz');
  }
  get log(): string {
    return readFileSync(join(this.root, 'data/start-dcs.log'), 'utf8');
  }
  get state(): State {
    return JSON.parse(readFileSync(join(this.root, 'data/weather-state.json'), 'utf8')) as State;
  }
  text(file = this.today): string {
    return zip(UNPACK, file, 'mission').toString();
  }

  /** The start time of the written mission, as DCS tells the hook. */
  get startTime(): string {
    return String((readLuaAssignment(this.text(), 'mission') as Record<string, unknown>).start_time);
  }

  /** The written mission as the SOT will read it, its start in Zulu. */
  mission(): { weather: MissionWeather; startZulu: string; fog: { at: string; visibilityM: number }[] } {
    const raw = readLuaAssignment(this.text(), 'mission') as Record<string, unknown>;
    const read = parseMissionWeather(raw.weather, raw);
    assert.ok(read.ok, JSON.stringify(read));
    const { Year, Month, Day } = raw.date as Record<string, number>;
    const local = Date.UTC(Year ?? 0, (Month ?? 0) - 1, Day) + (raw.start_time as number) * 1000;
    const zulu = (ms: number): string => new Date(ms - 3 * 3_600_000).toISOString().slice(0, 16);
    const fog = (read.value.fog?.keys ?? []).map((key) => ({ at: zulu(key.atLocalMs), visibilityM: key.visibilityM }));
    return { weather: read.value, startZulu: zulu(local), fog };
  }
}

const PLANNED = '2026-12-22T00:00:00Z';
let seed = 0;
const planOf = (request: Request | null = null): Plan =>
  makePlan({
    nowMs: at(PLANNED) + 7 * 3_600_000,
    restartHourZ: 6,
    stored: null,
    request,
    start: null,
    sim: null,
    presets: PRESETS,
    newSeed: () => seed++,
  });
/** A plan whose last day has fog. */
function foggy(): Plan {
  for (;;) {
    const plan = planOf();
    if (plan.days.at(-1)?.weather.fog != null) return plan;
  }
}
const requestAt = (start: { date: string; localTime: string } | null): Request => ({
  id: 'r-1',
  at: at(PLANNED),
  by: 'Admin',
  kind: 'SET',
  start,
  weather: {
    wind: { fromDegTrue: 200, speedMps: 5, turbulenceMps: 0 },
    clouds: null,
    visibilityM: 9000,
    fog: { fromZ: '02:00', untilZ: '07:30', visibilityM: 800 },
    temperatureSeaLevelC: 8,
    qnhHpa: 1010,
  },
});
const pack = (plan: Plan): string => JSON.stringify(makePackage(plan, at(PLANNED) + 7 * 3_600_000));

test('GitHub runs these tests', { skip: process.env.CI === undefined }, () => {
  assert.ok(hasPwsh, 'pwsh is missing on the runner');
});

describe('prepare-mission.ps1', { skip: hasPwsh ? false : 'no PowerShell here', concurrency: 4 }, () => {
  test("writes the day's weather, date and time, changes nothing else, and reports it", () =>
    withHost(async (host) => {
      const plan = planOf();
      host.answer.body = pack(plan);
      await host.start('2026-12-22T06:00:00Z');
      const [day] = plan.days;
      const { weather, startZulu } = host.mission();
      assert.equal(startZulu, '2026-12-21T20:01', host.log);
      assert.ok(Math.abs(weather.wind.fromDegTrue - (day?.weather.wind.fromDegTrue ?? NaN)) < 0.01);
      assert.ok(Math.abs(weather.qnhHpa - (day?.weather.qnhHpa ?? NaN)) < 0.01);

      const kept = (text: string): string[] =>
        text.split('\n').filter((line) => /triggers|say|inner|theatre|groups|end of|mission/.test(line));
      assert.deepEqual(kept(host.text()), kept(host.text(host.template)));
      assert.equal(host.text(host.template), MISSION.replace('THEATER', 'Syria'), 'the original is not changed');
      assert.equal(zip(UNPACK, host.today, 'options').toString(), 'options = {}');

      const cfg = readLuaAssignment(readFileSync(host.settings, 'utf8'), 'cfg') as Record<string, unknown>;
      assert.deepEqual(Object.values(cfg.missionList as object), [host.today, 'C:\\Missions\\old.miz']);
      assert.equal(cfg.listStartIndex, 1);
      assert.equal(cfg.port, 10308);
      assert.deepEqual(host.answer.reports, [
        {
          at: at('2026-12-22T06:00:00Z'),
          date: '2026-12-22',
          requestId: null,
          requestAt: null,
          mode: 'PACKAGE',
          detail: '',
        },
      ]);
      assert.deepEqual([...host.answer.tokens], ['Bearer secret']);
    }));

  test('goes on by itself: after the last planned day it repeats, fog and clock right; the report is sent later', () =>
    withHost(async (host) => {
      const plan = foggy();
      host.answer.body = pack(plan);
      await host.start('2026-12-22T05:45:00Z', { args: ['-RenewOnly'] });
      assert.equal(existsSync(host.today), false);
      await host.start('2027-01-05T06:00:00Z', { online: false });
      const keys = dayFor(plan.days, '2027-01-05')?.weather.fog?.keys ?? [];
      const { fog, startZulu } = host.mission();
      assert.ok(startZulu.startsWith('2027-01-04T21:01'), startZulu);
      assert.deepEqual(
        fog.slice(-keys.length).map((key) => [key.at, key.visibilityM]),
        keys.map((key) => [
          new Date(Math.round(key.atZuluMs / 1000) * 1000).toISOString().slice(0, 16),
          key.visibilityM,
        ]),
      );
      assert.equal(host.state.report?.mode, 'SAVED');
      await host.start('2027-01-05T06:10:00Z', { args: ['-RenewOnly'] });
      assert.equal(host.answer.reports.at(-1)?.date, '2027-01-05');
      assert.equal(host.state.report, null);
    }));

  test('in the small hours it is still the day before, with the clock of the sunset two hours ago', () =>
    withHost(async (host) => {
      host.answer.body = pack(planOf());
      await host.start('2026-12-23T02:00:00Z');
      assert.equal(host.answer.reports[0]?.date, '2026-12-22');
      assert.equal(host.mission().startZulu, '2026-12-22T16:01');
    }));

  test("an admin's request with its own time: taken once, kept through a crash, gone the next day", () =>
    withHost(async (host) => {
      const plan = planOf(requestAt({ date: '2026-07-01', localTime: '14:00' }));
      host.answer.body = pack(plan);
      await host.start('2026-12-22T15:00:00Z');
      assert.equal(host.mission().startZulu, '2026-07-01T11:00');
      assert.equal(host.mission().weather.wind.fromDegTrue, 200);
      await host.start('2026-12-22T20:00:00Z');
      const crash = host.mission();
      assert.equal(crash.startZulu, '2026-07-01T16:00');
      assert.deepEqual(
        crash.fog.slice(3, 5).map((key) => key.at),
        ['2026-07-02T02:00', '2026-07-02T07:30'],
      );
      const [first, second] = host.answer.reports;
      assert.equal(first?.requestAt, at('2026-12-22T15:00:00Z'));
      assert.equal(second?.requestAt, first.requestAt);
      await host.start('2026-12-23T06:00:00Z');
      assert.equal(host.mission().startZulu, '2026-12-22T20:01');
      assert.equal(host.answer.reports.at(-1)?.requestId, 'r-1');
      assert.ok(Math.abs(host.mission().weather.qnhHpa - (plan.days[1]?.weather.qnhHpa ?? 0)) < 0.01);
    }));

  test('a reload inside the running server: the clock of now, and an open request, used once DCS runs it', () =>
    withHost(async (host) => {
      host.answer.body = pack(planOf());
      await host.start('2026-12-22T06:00:00Z');
      const settings = readFileSync(host.settings, 'utf8');
      host.answer.body = pack(planOf(requestAt({ date: '2026-07-01', localTime: '14:00' })));
      await host.start('2026-12-22T15:00:00Z', { args: ['-Reload'] });
      assert.equal(host.mission().startZulu, '2026-07-01T11:00');
      assert.equal(host.answer.reports.length, 1, 'not used yet');
      await host.start('2026-12-22T15:00:30Z', { args: ['-Started', host.startTime] });
      assert.equal(host.answer.reports.at(-1)?.requestId, 'r-1');
      assert.equal(host.answer.reports.at(-1)?.requestAt, at('2026-12-22T15:00:00Z'));
      await host.start('2026-12-22T17:00:00Z', { args: ['-Reload'] });
      assert.equal(host.mission().startZulu, '2026-07-01T13:00', "the request's clock went on");
      assert.equal(readFileSync(host.settings, 'utf8'), settings, 'a running DCS holds its own list');
    }));

  test('a reload without a request starts by the sunset rule, however long DCS has run', () =>
    withHost(async (host) => {
      host.answer.body = pack(planOf());
      await host.start('2026-12-22T06:00:00Z');
      await host.start('2026-12-22T20:00:00Z', { args: ['-Reload'] });
      assert.equal(host.mission().startZulu, '2026-12-22T10:00');
    }));

  test('a stop because DCS closes, or a load that came too early, uses no request up', () =>
    withHost(async (host) => {
      host.answer.body = pack(planOf());
      await host.start('2026-12-22T06:00:00Z');
      const running = host.startTime;
      host.answer.body = pack(planOf(requestAt({ date: '2026-07-01', localTime: '14:00' })));
      await host.start('2026-12-22T15:00:00Z', { args: ['-Reload'] });
      await host.start('2026-12-22T15:00:30Z', { args: ['-Started', running] });
      assert.match(host.log, /loaded before the reloaded mission was written/);
      await host.start('2026-12-23T05:58:00Z', { args: ['-Reload'] });
      await host.start('2026-12-23T06:01:00Z');
      assert.equal(host.mission().startZulu, '2026-07-01T11:00');
      assert.deepEqual(
        host.answer.reports.map((report) => report.requestId),
        [null, 'r-1'],
      );
      assert.equal(host.answer.reports.at(-1)?.requestAt, at('2026-12-23T06:01:00Z'));
    }));

  test('a start in the middle of the fog begins in it', () =>
    withHost(async (host) => {
      host.answer.body = pack(planOf(requestAt(null)));
      await host.start('2026-12-23T13:35:00Z'); // 04:00Z in-game
      const { fog, startZulu } = host.mission();
      assert.deepEqual(fog[0], { at: startZulu, visibilityM: 800 });
      assert.equal(fog[1]?.at, '2026-12-23T07:30');
    }));

  test('refuses anything but a plain table, and uses the package it has', () =>
    withHost(async (host) => {
      const plan = planOf();
      const good = pack(plan);
      host.answer.body = good;
      await host.start('2026-12-22T05:45:00Z', { args: ['-RenewOnly'] });
      for (const evil of [
        '["a"] = os.execute("x"),',
        '["a"] = 1, } os = {',
        '} , ["x"] = {',
        '["a"] = [[x]],',
        '["a"] = "\\n",',
      ]) {
        const bad = makePackage(plan, at(PLANNED) + 7 * 3_600_000);
        bad.days.forEach((day) => (day.table = evil));
        host.answer.body = JSON.stringify(bad);
        await host.start('2026-12-22T05:50:00Z', { args: ['-RenewOnly'] });
        assert.match(host.log, /no new package: the weather table/, evil);
        assert.equal(readFileSync(join(host.root, 'data/weather-package.json'), 'utf8'), good, evil);
      }
    }));

  test('without a package, or a mission, nothing is touched and it says so', () =>
    withHost(async (host) => {
      await host.start('2026-12-22T06:00:00Z', { online: false });
      assert.equal(existsSync(host.today), false);
      assert.equal(readFileSync(host.settings, 'utf8'), SETTINGS);
      assert.equal(host.state.report?.mode, 'FALLBACK');
      host.answer.body = pack(planOf());
      rmSync(host.template);
      await host.start('2026-12-22T06:00:00Z');
      assert.equal(readFileSync(host.settings, 'utf8'), SETTINGS);
      assert.match(host.log, /no mission in Missions/);
    }));

  test('a mission of another theater runs as it was built', () =>
    withHost(async (host) => {
      host.answer.body = pack(planOf());
      await host.start('2026-12-22T06:00:00Z');
      assert.equal(host.text(), host.text(host.template));
      assert.equal(host.answer.reports[0]?.mode, 'FALLBACK');
      assert.ok(readFileSync(host.settings, 'utf8').includes('SOURCE_today.miz'));
    }, 'Caucasus'));
});
