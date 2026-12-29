'use strict';

// The DCS side of moving aircraft on the ground (docs/adr/0221; tools/dcs-ground/SourceGround.lua): what is asked of it, in its own JSON over
// DCS-gRPC's HookService.Eval, and what it last said. Without it nobody taxis on our word: `isUp` is false and DCS does as it likes.
//   - once a second it is asked for every aircraft it moves; an answer older than STALE_MS says nothing any more
//   - an order is the whole of what an aircraft is to do, and sent again until the hook has it: when it differs from the last one it took, and
//     after the hook lost it (a mission load)
//   - one question at a time: the next look waits for the answer to the last
//   - the jets on a ship's deck are asked for and told beside them (on-deck.js), where the hook is new enough to know how (`isDeckUp`)
// `id` is DCS's object id of the unit (Unit.id_), which the hook side knows nothing else by.

const { text } = require('../traffic/dcs-lua.js');
const { createOnDeck } = require('./on-deck.js');

const VERSION = 4;
const TAXI_VERSION = 1; // one that lets an AI aircraft taxi to its catapult
const APPROACH_VERSION = 1; // one that says a ship's Case and lets an aircraft begin its approach to her where we want
const FINAL_VERSION = 1; // one that holds an aircraft on the line to a ship's wires
const DECK_VERSION = 2; // one that also gives a jet's spot back and puts it in the hangar
const STALE_MS = 5_000;
const HELLO_MS = 30_000;
const ANSWER_MS = 8_000;
const STRAY_LOOKS = 60; // after a start of crc-sync it takes a while to know them again; let go at once they would roll on by themselves

const luaOf = (question) => `if not SOURCE_GROUND then return '{"ok":false,"why":"no SourceGround hook"}' end return SOURCE_GROUND.call(${text(JSON.stringify(question))})`;
/** Without a way's points: the hook keeps the ways it was given. */
const brief = (order) => (order.way ? { ...order, way: { key: order.way.key } } : order);

/** @param {{ evalHook(lua): Promise<object>, linkUp(): boolean, wallClock: { now() }, log: { info, warn } }} d */
function createGroundHook({ evalHook, linkUp, wallClock, log }) {
  const wanted = new Map(); // object id -> the order it is to have
  const taken = new Map();  // object id -> { text: the order it has, wayKey }
  const seen = new Map();   // object id -> what it said of it
  const deck = createOnDeck();
  let up = false;
  let knowsDecks = false;
  let knowsTaxi = false;
  let knowsApproach = false;
  let knowsFinal = false;
  const taxis = new Map();  // object id -> { shipId, onAnswer }: those that may taxi to a catapult, each asked for once
  const onceEach = [];      // { question, onAnswer }: asked once, in this mission
  let seenAt = -Infinity;
  let askedAt = null;       // of the question on its way
  let helloAt = -Infinity;
  let told = null;
  let mission = null;       // the DCS side's number of it: object ids are given anew in each
  const strays = new Map(); // id -> how many looks in a row the hook had one nobody wants moved

  function tell(why) {
    if (told !== why) (why === null ? log.info : log.warn)(why === null ? 'aircraft are moved on the ground' : 'no aircraft is moved on the ground', { reason: why });
    told = why;
  }

  function lost(why) {
    up = false;
    for (const known of [taken, seen]) known.clear();
    deck.lost();
    taxis.clear();
    onceEach.length = 0;
    tell(why);
  }

  /** An order of the last mission is never sent in the next: its ids are others' there. */
  function inMission(number) {
    if (number !== mission) { for (const known of [wanted, strays]) known.clear(); deck.clear(); }
    mission = number;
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
    else if (answer?.ok) { inMission(answer.mission); up = true; knowsDecks = answer.deck === DECK_VERSION; knowsTaxi = answer.taxi === TAXI_VERSION; knowsApproach = answer.approach === APPROACH_VERSION; knowsFinal = answer.final === FINAL_VERSION; seenAt = wallClock.now(); tell(null); } else lost(answer?.why ?? 'no answer');
  }

  /** What differs from what the hook has, sent; the ones it is to let go of too. */
  async function send() {
    const due = [...wanted].filter(([id, order]) => taken.get(id)?.text !== JSON.stringify(brief(order)));
    const gone = [...new Set([...taken.keys(), ...[...strays].filter(([, looks]) => looks >= STRAY_LOOKS).map(([id]) => id)])].filter(id => !wanted.has(id));
    if (gone.length) {
      const { ok } = await ask({ do: 'forget', ids: gone });
      if (ok) for (const id of gone) for (const known of [taken, seen, strays]) known.delete(id);
    }
    if (!due.length) return;
    const orders = due.map(([id, order]) => ({ id, ...(order.way && taken.get(id)?.wayKey === order.way.key ? brief(order) : order) }));
    const { ok, why } = await ask({ do: 'drive', mission, orders });
    if (ok) for (const [id, order] of due) taken.set(id, { text: JSON.stringify(brief(order)), wayKey: order.way?.key ?? null });
    else log.warn('the ground hook did not take an order', { why });
  }

  async function look() {
    const answer = await ask({ do: 'look' });
    if (!answer?.ok) { lost(answer?.why ?? 'no answer'); return; }
    if (answer.mission !== mission) { lost('DCS runs another mission'); return; }
    seen.clear();
    // Lua writes an empty list as an object
    for (const a of Array.isArray(answer.aircraft) ? answer.aircraft : []) seen.set(a.id, a);
    const alone = [...seen.keys()].filter(id => !wanted.has(id) && !taken.has(id)).map(id => [id, (strays.get(id) ?? 0) + 1]);
    strays.clear();
    for (const [id, looks] of alone) strays.set(id, looks);
    seenAt = wallClock.now();
    for (const id of taken.keys()) if (!seen.has(id)) taken.delete(id);
  }

  async function workDecks() {
    if (!deck.isAny()) return;
    const due = deck.due();
    if (due.length) {
      const { ok, why } = await ask({ do: 'deck', mission, orders: due });
      if (ok) deck.took(due); else log.warn('the ground hook did not take an order on a deck', { why });
    }
    const answer = await ask({ do: 'deckLook' });
    if (answer?.ok && answer.mission === mission) deck.saw(Array.isArray(answer.objects) ? answer.objects : []);
  }

  async function workTaxis() {
    const due = [...taxis];
    taxis.clear();
    for (const [id, { shipId, onAnswer }] of due) {
      const answer = await ask({ do: 'deckTaxi', mission, shipId, id });
      if (answer?.ok) onAnswer({ status: answer.status ?? null, isTold: answer.isTold === true });
      else log.warn('the ground hook did not let an aircraft taxi on a deck', { why: answer?.why ?? 'no answer' });
    }
  }

  async function workOnce() {
    for (const { question, onAnswer } of onceEach.splice(0)) onAnswer(await ask({ ...question, mission }));
  }

  const isUp = () => up && linkUp() && wallClock.now() - seenAt < STALE_MS;

  return {
    isUp,
    /** The mission DCS's object ids are of: one learned in another is not to be used. */
    mission: () => mission,
    /** @param {{ way?: { key: string, to: 'RUNWAY'|'SPOT', points: [number, number][] }|null, stopM?: number|null, tower?: 'TAXI'|'GO'|null }} order movement.lua's */
    drive(id, order) { wanted.set(id, order); },
    /** DCS's own again. */
    forget(id) { wanted.delete(id); },
    /** @returns {{ key, alongM, offM, kt, isSet, why, status }|null} what the hook last said of the aircraft */
    of: (id) => (isUp() ? seen.get(id) ?? null : null),
    isDeckUp: () => isUp() && knowsDecks,
    /** @param {object} order on-deck.js's: where a jet on a ship is to stand, or its way */
    moveOnDeck(id, order) { deck.put(id, order); },
    dropOnDeck(id) { deck.drop(id); },
    onDeck: (id) => (isUp() ? deck.of(id) : null),
    canTaxi: () => isUp() && knowsTaxi,
    canSetApproach: () => isUp() && knowsApproach,
    canHoldFinal: () => isUp() && knowsFinal,
    /** One that is told to land on a ship is held on the line to her wires. @param {{ id, shipId, line: { f, r, deg }, touchF, upM, slope }} order final.lua's @param {(isHeld: boolean) => void} onAnswer */
    holdFinal(order, onAnswer) { onceEach.push({ question: { do: 'final', ...order }, onAnswer: (a) => onAnswer(a?.ok === true) }); },
    /** The recovery Case DCS lets a ship's aircraft fly. @param {(recoveryCase: 1|2|3|null) => void} onAnswer null: not known */
    askCase(shipId, onAnswer) { onceEach.push({ question: { do: 'deckCase', shipId }, onAnswer: (a) => onAnswer(a?.ok ? a.case ?? null : null) }); },
    /** One that is told to land on a ship begins now, `nm` astern at `angels` thousand feet. @param {(isSet: boolean) => void} onAnswer false: she has no place for it yet */
    setApproach({ id, shipId, angels, nm }, onAnswer) { onceEach.push({ question: { do: 'deckApproach', shipId, id, inMin: 0, angels, nm }, onAnswer: (a) => onAnswer(a?.isSet === true) }); },
    /** An AI aircraft on a ship may taxi to its catapult, should DCS still have it as starting. @param {(a: { status, isTold }) => void} onAnswer */
    letTaxi(id, shipId, onAnswer) { taxis.set(id, { shipId, onAnswer }); },
    missionLoaded() { inMission(null); lost('a mission was loaded'); helloAt = -Infinity; },
    /** Once a second. @returns {Promise<void>} when what it asked was answered */
    async tick() {
      const now = wallClock.now();
      if (!linkUp()) { if (up) lost('no link to DCS'); return; }
      if (askedAt !== null && now - askedAt < ANSWER_MS) return;
      if (!up) { if (now - helloAt >= HELLO_MS) await hello(); return; }
      await send();
      if (up) await look();
      if (up && knowsDecks) await workDecks();
      if (up && knowsTaxi) await workTaxis();
      if (up) await workOnce();
    },
  };
}

module.exports = { createGroundHook, VERSION };
