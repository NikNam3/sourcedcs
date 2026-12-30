'use strict';

// The FOD walk: everybody abreast across the deck, from the bow to the stern, one stretch after the other so that the line stays one (NATOPS 3.4). Pure.
//   lineAhead(deck, ids, isBegin, isOpen, now)   { id: { f, r } | null } the places of the next line, by who stands farthest left now; null: there is no room for him in this one
//   isLineThere(deck, ids, key, sinceMs, now)    enough of them are: nobody waits long for one who has to go round something
//   isAtStern(deck, ids)
//   stepOff(deck, use, now)                      { people: { id: { way, since } } } all who only have to walk straight on set out together, or null

const G = require('../geometry.js');
const M = require('../movers.js');
const { isShut } = require('../foot-way.js');
const { apart, awayFrom, needOf, standingOn, roomOnDeck } = require('../crew-near.js');
const { roleOf } = require('./state.js');

const BOW_F = 150, STERN_F = -145, STRETCH_M = 12, ROWS_M = 1.8, EDGE_M = 1.5, MOST_ASIDE_M = 9, ENOUGH = 0.8, SOME = 0.5, LATE_MS = 12_000, STRETCH_MS = 30_000, GATHER_MS = 100_000, THERE_M = 1, LOOK_M = 0.8;
const placeOf = (deck, id, now) => M.placeOf({ ...deck.crew.people[id], role: roleOf(deck.crew, id) }, now);

function widthAt(plan, f) {
  const rs = [];
  for (let r = -44; r <= 44; r += 0.5) if (G.isOnDeck(plan, { f, r })) rs.push(r);
  return [rs[0] + EDGE_M, rs.at(-1) - EDGE_M];
}

/** How many stretches the line has come, by where they were told to go last; null: there was room for nobody. */
function stretchesDone(deck, ids) {
  const fs = ids.map(id => deck.crew.people[id].goal?.f).filter(Number.isFinite);
  return fs.length ? Math.max(...fs.map(f => Math.round((BOW_F - f) / STRETCH_M))) : null;
}
const LAST = Math.floor((BOW_F - STERN_F) / STRETCH_M);
const isAtStern = (deck, ids) => (stretchesDone(deck, ids) ?? LAST) >= LAST;

function lineAhead(deck, ids, isBegin, isOpen, now) {
  const f = BOW_F - STRETCH_M * (isBegin ? 0 : Math.min(LAST, (stretchesDone(deck, ids) ?? LAST) + 1)), [a, b] = widthAt(deck.plan, f), got = [], out = {};
  [...ids].sort((x, y) => placeOf(deck, x, now).r - placeOf(deck, y, now).r).forEach((id, i) => {
    const r = a + (b - a) * (ids.length === 1 ? 0.5 : i / (ids.length - 1)), isGood = (p) => isOpen(p, 'HANDLER') && got.every(q => G.gap(p, q) >= 1.2);
    out[id] = null;
    for (let aside = 0; aside <= MOST_ASIDE_M && !out[id]; aside += 1) for (const p of [{ f, r: r + aside }, { f, r: r - aside }, { f: f + ROWS_M, r: r + aside }, { f: f + ROWS_M, r: r - aside }]) if (!out[id] && isGood(p)) out[id] = p;
    if (out[id]) got.push(out[id]);
  });
  return out;
}

function isLineThere(deck, ids, key, sinceMs, isBegin, now) {
  const all = ids.map(id => deck.crew.people[id]).filter(m => m.goal !== null);
  if (all.some(m => m.goalOf !== key)) return false;
  const there = ids.filter((id) => { const { goal } = deck.crew.people[id]; return goal !== null && G.gap(placeOf(deck, id, now), goal) < THERE_M; }).length;
  return there >= all.length * ENOUGH || (sinceMs >= (isBegin ? GATHER_MS : LATE_MS) && there >= all.length * SOME) || sinceMs >= (isBegin ? GATHER_MS + LATE_MS : STRETCH_MS);
}

function stepOff(deck, use, now) {
  const job = Object.values(deck.crew.jobs).find(j => j.kind === 'FOD' && j.at?.at(-1)?.step === 'walk');
  if (!job) return null;
  const ids = new Set(Object.values(job.posts)), standing = standingOn(deck), others = M.allOf(deck.teams).filter(([id]) => !ids.has(id)).map(([, m]) => ({ role: m.role, at: M.placeOf(m, now), to: m.way?.at(-1) ?? m.at })), out = {};
  for (const id of ids) {
    const m = { ...deck.crew.people[id], role: roleOf(deck.crew, id) }, at = M.placeOf(m, now), long = m.goal ? G.gap(at, m.goal) : 0;
    if (long < THERE_M / 2 || long > STRETCH_M * 1.8 || M.isMoving(m, now)) continue;
    const isClear = Array.from({ length: Math.ceil(long / LOOK_M) }, (_, i) => Math.min(1, (i + 1) * LOOK_M / long)).map(k => ({ f: at.f + (m.goal.f - at.f) * k, r: at.r + (m.goal.r - at.r) * k }))
      .every(p => roomOnDeck(deck, p) >= 0 && !isShut(deck, use, p) && standing.every(o => G.gap(o, p) > 24 || awayFrom(o, p) >= needOf(m)) && others.every(o => G.gap(o.at, p) >= apart(o.role, m.role) && G.gap(o.to, p) >= apart(o.role, m.role)));
    if (isClear) out[id] = { ...deck.crew.people[id], way: [at, { f: m.goal.f, r: m.goal.r }], since: now };
  }
  const fellows = [...ids].map(id => ({ id, at: placeOf(deck, id, now) })), isMeeting = (id) => { const [p, q] = out[id].way, long = G.gap(p, q); // one of the line who does not set out with them
    return fellows.some(o => o.id !== id && !out[o.id] && Array.from({ length: Math.ceil(long / LOOK_M) + 1 }, (_, i) => Math.min(1, i * LOOK_M / long)).some(k => G.gap(o.at, { f: p.f + (q.f - p.f) * k, r: p.r + (q.r - p.r) * k }) < apart('HANDLER', 'HANDLER'))); };
  for (let left = Object.keys(out).filter(isMeeting); left.length; left = Object.keys(out).filter(isMeeting)) for (const id of left) delete out[id];
  return Object.keys(out).length ? { people: out } : null;
}

module.exports = { lineAhead, isLineThere, isAtStern, stepOff };
