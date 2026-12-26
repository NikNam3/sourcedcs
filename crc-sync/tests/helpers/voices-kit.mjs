// The simulated pilots' voices (src/voices/) over the invented Centers of centers-kit.mjs. The text to speech is a fake that
// writes down what it is asked and answers three frames; SRS is a fake connection, always ready, or what `createConnection`
// gives. `kit` is the kit below, `flyingKit` or arrival-kit.mjs's. `pass(s)` lets seconds pass in quarters: aircraft and strips by the second, the voices and their timers by the quarter.
import { createRequire } from 'node:module';
import { flyingKit } from './centers-kit.mjs';

const require = createRequire(import.meta.url);
const { createVoices } = require('../../src/voices/index.js');
const { loadVoiceSettings } = require('../../src/voices/settings.js');

/** West and Mid have a VHF and a UHF frequency, East only UHF, North none. */
export const FREQUENCIES = Object.freeze({ CTR_WEST: [120.3, 251.0], CTR_MID: [132.85, 305.5], CTR_EAST: [277.8], CTR_NORTH: [], SEC_A: [133.0], SEC_B: [133.025], SEC_C: [133.05] });
const FRAMES = [Buffer.from([1]), Buffer.from([2, 2]), Buffer.from([3])];

/** The container's answer: each frame behind its length. */
export const bodyOf = (frames) => Buffer.concat(frames.flatMap(f => { const n = Buffer.alloc(2); n.writeUInt16BE(f.length); return [n, f]; }));

const settle = async () => { for (let i = 0; i < 5; i++) await new Promise(setImmediate); };

export function voicesKit({ createConnection, frequencies = FREQUENCIES, kit = flyingKit, ...options } = {}) {
  const k = kit({ ...options, pilotVoices: { canRepeat: (...a) => voices.canRepeat(...a), repeat: (...a) => voices.repeat(...a), unable: (...a) => voices.unable(...a) } });
  const asked = []; // what the text to speech was asked, `{ text, model, speaker, speed, sound }`
  const piper = { isUp: true, frames: FRAMES, takesMs: 0 };
  const conns = [];
  const sent = []; // every packet the fake connections sent
  const timers = [];

  function fakeConnection({ onPacket }) {
    const c = { guid: `pilots${conns.length}`.padEnd(22, '0'), tuned: [], isUp: true, channels: () => c.tuned.slice(), setChannels: (cs) => { c.tuned = cs.slice(); },
      send: (p) => { sent.push(p); return true; }, stop: () => { c.tuned = []; },
      state: () => ({ connected: c.isUp, udpReady: c.isUp, error: null }),
      hear: (khz) => onPacket({ frequencies: [khz * 1000], modulations: [0], encryptions: [0] }, c) };
    conns.push(c);
    return c;
  }

  const settings = { ...loadVoiceSettings({ env: k.env }), readbackS: [2, 2], checkInS: [5, 5], facilities: { C_WEST: 'West', C_MID: 'Mid', C_EAST: 'East', C_NORTH: 'North', C_ACC: 'Acc', QFIELD: 'Invented' } };
  const voices = createVoices({
    piper: { url: 'http://piper.test', fetch: async (_url, { body }) => {
      asked.push(JSON.parse(body));
      if (piper.takesMs) await new Promise(done => { timers.push({ fn: done, at: k.t.wall + piper.takesMs }); });
      if (!piper.isUp) throw Object.assign(new TypeError('fetch failed'), { cause: { code: 'ECONNREFUSED' } });
      return new Response(bodyOf(piper.frames));
    } },
    settings, flight: k.flight, whoWorks: k.whoWorks,
    positionFrequencies: (facilityId) => Object.fromEntries(k.directory.positionsOf(facilityId).map(p => [p, frequencies[p].map(mhz => ({ label: '', mhz }))])),
    transitionAltFt: () => 10_000, airportName: () => null, createConnection: createConnection ?? fakeConnection, clock: k.clock, wallClock: k.wallClock, random: () => 0,
    timers: { setTimeout: (fn, ms) => { const x = { fn, at: k.t.wall + ms }; timers.push(x); return x; }, clearTimeout: (x) => { timers.splice(timers.indexOf(x), 1); } },
    log: k.log });

  /** Every timer due by now, each at its own time. */
  function fire() {
    const now = k.t.wall;
    for (;;) {
      const x = timers.filter(t => t.at <= now).sort((a, b) => a.at - b.at)[0];
      if (!x) break;
      timers.splice(timers.indexOf(x), 1);
      k.t.wall = x.at;
      x.fn();
    }
    k.t.wall = now;
  }

  /** The process did nothing until now: what was due meanwhile runs late. */
  const stall = () => { for (const x of timers) x.at = Math.max(x.at, k.t.wall); };

  async function pass(s, each = () => {}) {
    for (let i = 0; i < s; i++) {
      await k.run(1);
      k.t.wall -= 1000;
      for (let q = 0; q < 4; q++) {
        k.t.wall += 250;
        fire();
        voices.tick();
        each();
        await settle();
      }
    }
  }
  /** The calls sent, as `[khz, text]`: a call is as many packets as the answer has frames. */
  const heard = () => sent.filter((_, i) => i % piper.frames.length === 0).map(p => p.frequencies[0] / 1000);

  return { ...k, voices, asked, piper, conns, sent, heard, pass, stall, settings,
    texts: () => asked.map(a => a.text),
    undo: (pos, id) => k.flight.commands.undo({ hat: pos, sessionHats: [pos], subjectId: id }),
    warned: (text) => k.logs.filter(([m]) => m.includes(text)) };
}
