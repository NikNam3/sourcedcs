'use strict';

// What DCS has to be told so that players see the tugs and people of a flight deck go (docs/adr/0237). Pure. Each of them is one by itself: his own job, place and way come from the fact deckTeams.
//   walksDue(deck, now, told)   [{ id, role, key, to: { f, r, h } }] those to be told something now, `told` { id: { key, to, at } } what each was told last and when.
//                               h in degrees from the bow, as he shall stand there or go on
//   A way of his own: one order for each straight stretch, at the moment he comes to its beginning. An order given again on the way makes players see him hop (seen on the ship, 2026-12-30).
//   With a cart or a tow: to where his place is a moment later, again when he is nearly there. Never further ahead: he would walk to where it is going to turn before it does.
//   A tug on its bar is not told: DCS keeps it at the nose of the jet, which it alone knows to the frame.

const G = require('./geometry.js');
const M = require('./movers.js');
const C = require('./crew-room.js');

const AHEAD_MS = 3_000, AGAIN_MS = 2_000, SAME_M = 0.6;

const toward = (p, q) => ((Math.atan2(q.r - p.r, q.f - p.f) * 180 / Math.PI) + 360) % 360;

/** The stretch of his way he is on: its number, 1 the first. */
function stretchAt(m, now) {
  let left = (now - m.since) / 1000 * M.FAST[m.role];
  for (let i = 1; i < m.way.length; i += 1) { left -= G.gap(m.way[i - 1], m.way[i]); if (left < 0) return i; }
  return m.way.length - 1;
}

const TALK_M = 2.2;
/** Whom he faces when he stands: the jet of his job, else what he is there for (pastimes.js), else who stands beside him, else as he came. */
function facing(deck, m, at, came) {
  if (m.side === null && Number.isFinite(m.look)) return m.look;
  if (m.side === null && deck.teams) {
    const mates = Object.values(deck.teams.people).map(o => (o.way ? o.way.at(-1) : o.at)).filter(p => G.gap(p, at) > 0.05 && G.gap(p, at) <= TALK_M);
    if (mates.length) return toward(at, { f: mates.reduce((sum, p) => sum + p.f, 0) / mates.length, r: mates.reduce((sum, p) => sum + p.r, 0) / mates.length });
  }
  const jet = m.side === null ? null : deck.jets[m.side];
  return jet?.at && G.gap(jet.at, at) > 0.5 ? toward(at, jet.at) : came;
}

function onHisWay(deck, id, m, now) {
  if (now < m.since) return null; // he sets out later
  const i = stretchAt(m, now), to = m.way[i], isLast = i === m.way.length - 1, came = toward(m.way[i - 1], to);
  return { id, role: m.role, key: `way ${m.since} ${i}`, to: { f: to.f, r: to.r, h: isLast ? facing(deck, m, to, came) : toward(to, m.way[i + 1]) } };
}

function goingAlong(id, m, key, here, then, last, now) {
  if (last?.key === key && now - last.at < AGAIN_MS) return null;
  if (last?.key === key && G.gap(last.to, then) < SAME_M) return null;
  return { id, role: m.role, key, to: { f: then.f, r: then.r, h: G.gap(here, then) > 0.05 ? toward(here, then) : last?.to.h ?? 0 } };
}

function walksDue(deck, now, told) {
  if (!deck.teams) return [];
  const { jobs } = deck.teams, here = C.placesOf(deck, now), then = C.placesOf(deck, now + AHEAD_MS);
  return M.allOf(deck.teams).flatMap(([id, m]) => {
    const job = jobs[m.side], isWith = M.isTogether(job) && id !== job.cart, last = told[id];
    if (isWith && id === job.tug) return [];
    if (isWith) return goingAlong(id, m, `with ${m.side} ${job.state} ${job.since}`, here[id], then[id], last, now) ?? [];
    const due = m.way ? onHisWay(deck, id, m, now) : { id, role: m.role, key: `at ${m.at.f.toFixed(1)} ${m.at.r.toFixed(1)}`, to: { ...m.at, h: facing(deck, m, m.at, last?.to.h ?? 0) } };
    return due && due.key !== last?.key ? [due] : [];
  });
}

/** Where he looks now, degrees from the bow. */
function headingOf(deck, m, now) {
  if (!m.way) return facing(deck, m, m.at, 0);
  const i = stretchAt(m, now), came = toward(m.way[i - 1], m.way[i]);
  return M.isMoving(m, now) ? came : facing(deck, m, m.way.at(-1), came);
}

module.exports = { walksDue, headingOf };
