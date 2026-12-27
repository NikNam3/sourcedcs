'use strict';

// The DCS side of moving aircraft on the ground (docs/adr/0221; tools/dcs-ground/SourceGround.lua): what is asked of it, in its own JSON over
// DCS-gRPC's HookService.Eval, and what it last said. Without it nobody taxis on our word: `isUp` is false and DCS does as it likes.
//   - once a second it is asked for every aircraft it moves; an answer older than STALE_MS says nothing any more
//   - an order is the whole of what an aircraft is to do, and sent again until the hook has it: when it differs from the last one it took, and
//     after the hook lost it (a mission load)
//   - one question at a time: the next look waits for the answer to the last
// `id` is DCS's object id of the unit (Unit.id_), which the hook side knows nothing else by.

const { text } = require('../traffic/dcs-lua.js');

const VERSION = 3;
const STALE_MS = 5_000;
const HELLO_MS = 30_000;
const ANSWER_MS = 8_000;

const luaOf = (question) => `if not SOURCE_GROUND then return '{"ok":false,"why":"no SourceGround hook"}' end return SOURCE_GROUND.call(${text(JSON.stringify(question))})`;
/** Without a way's points: the hook keeps the ways it was given. */
const brief = (order) => (order.way ? { ...order, way: { key: order.way.key } } : order);

/** @param {{ evalHook(lua): Promise<object>, linkUp(): boolean, wallClock: { now() }, log: { info, warn } }} d */
function createGroundHook({ evalHook, linkUp, wallClock, log }) {
  const wanted = new Map(); // object id -> the order it is to have
  const taken = new Map();  // object id -> { text: the order it has, wayKey }
  const seen = new Map();   // object id -> what it said of it
  let up = false;
  let seenAt = -Infinity;
  let askedAt = null;       // of the question on its way
  let helloAt = -Infinity;
  let told = null;

  function tell(why) {
    if (told !== why) (why === null ? log.info : log.warn)(why === null ? 'aircraft are moved on the ground' : 'no aircraft is moved on the ground', { reason: why });
    told = why;
  }

  function lost(why) {
    up = false;
    for (const known of [taken, seen]) known.clear();
    tell(why);
  }

  async function ask(question) {
    const mine = wallClock.now();
    askedAt = mine;
    try {
      return await evalHook(luaOf(question));
    } catch (e) {
      return { ok: false, why: e?.message ?? 'no answer' };
    } finally {
      if (askedAt === mine) askedAt = null;
    }
  }

  async function hello() {
    helloAt = wallClock.now();
    const answer = await ask({ do: 'hello' });
    if (answer?.ok && answer.version !== VERSION) lost(`the hook is version ${answer.version}, not ${VERSION}`);
    else if (answer?.ok) { up = true; seenAt = wallClock.now(); tell(null); } else lost(answer?.why ?? 'no answer');
  }

  /** What differs from what the hook has, sent; the ones it is to let go of too. */
  async function send() {
    const due = [...wanted].filter(([id, order]) => taken.get(id)?.text !== JSON.stringify(brief(order)));
    const gone = [...taken.keys()].filter(id => !wanted.has(id));
    if (gone.length) {
      const { ok } = await ask({ do: 'forget', ids: gone });
      if (ok) for (const id of gone) { taken.delete(id); seen.delete(id); }
    }
    if (!due.length) return;
    const orders = due.map(([id, order]) => ({ id, ...(order.way && taken.get(id)?.wayKey === order.way.key ? brief(order) : order) }));
    const { ok, why } = await ask({ do: 'drive', orders });
    if (ok) for (const [id, order] of due) taken.set(id, { text: JSON.stringify(brief(order)), wayKey: order.way?.key ?? null });
    else log.warn('the ground hook did not take an order', { why });
  }

  async function look() {
    const answer = await ask({ do: 'look' });
    if (!answer?.ok) { lost(answer?.why ?? 'no answer'); return; }
    seen.clear();
    // Lua writes an empty list as an object
    for (const a of Array.isArray(answer.aircraft) ? answer.aircraft : []) seen.set(a.id, a);
    seenAt = wallClock.now();
    for (const id of taken.keys()) if (!seen.has(id)) taken.delete(id);
  }

  const isUp = () => up && linkUp() && wallClock.now() - seenAt < STALE_MS;

  return {
    isUp,
    /** @param {{ way?: { key: string, to: 'RUNWAY'|'SPOT', points: [number, number][] }|null, stopM?: number|null, tower?: 'TAXI'|'GO'|null }} order movement.lua's */
    drive(id, order) { wanted.set(id, order); },
    /** DCS's own again. */
    forget(id) { wanted.delete(id); },
    /** @returns {{ key, alongM, offM, kt, isSet, why, status, mayLand }|null} what the hook last said of the aircraft */
    of: (id) => (isUp() ? seen.get(id) ?? null : null),
    missionLoaded() { wanted.clear(); lost('a mission was loaded'); helloAt = -Infinity; },
    /** Once a second. @returns {Promise<void>} when what it asked was answered */
    async tick() {
      const now = wallClock.now();
      if (!linkUp()) { if (up) lost('no link to DCS'); return; }
      if (askedAt !== null && now - askedAt < ANSWER_MS) return;
      if (!up) { if (now - helloAt >= HELLO_MS) await hello(); return; }
      await send();
      if (up) await look();
    },
  };
}

module.exports = { createGroundHook, VERSION };
