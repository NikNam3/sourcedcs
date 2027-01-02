// Time stamps on the Petri net's tokens. A move stays one instant step: it takes the latest stamp of everything it picks up, adds its own duration and puts the tokens back with the new stamp. No clock.
//   begin(net, tugs) -> deck { now, at: { spot | 'jet <id>' (below): { t, by } }, tugs: [{ no, f, r, t, by }], log: [{ key, id, startS, endS, by, why, … }] }; by = the move that set the stamp, -1 = from the start
//   asks(net, deck, m, id) -> { needs: [{ why, key, t, by }], startS, endS, tug }   play(net, deck, m, id) -> the next deck   critical(deck) -> [index of a move], first to last
import { can, make } from './petri.mjs';
export const S = { BAR: 15, OFF: 15, OUT: 25, TUG: 0.404, TOW: 19.1, PER_M: 0.498, RIDE: 30, BELOW: 20 }; // bar on, bar off, place free after starting to roll; a tug's drive per metre; a tow; one way of an elevator; elevator to hangar. 30 + 20 + 30 = the 80 s of a whole ride
const far = (a, b) => Math.hypot(a.f - b.f, a.r - b.r), spot = (net, key) => net.spots.find(s => s.key === key);
export const begin = (net, tugs) => ({ now: net.start, at: Object.fromEntries(net.spots.filter(s => s.is !== 'HANGAR').map(s => [s.key, { t: 0, by: -1 }])), tugs: tugs.map((p, i) => ({ no: i + 1, ...p, t: 0, by: -1 })), log: [] });
const seatsOf = (net, no) => net.spots.filter(s => s.is === 'SEAT' && s.lift === no).map(s => s.key);
export function asks(net, d, m, id) {
  const needs = [], add = (why, key, { t, by }) => needs.push({ why, key, t, by }); let tug = null, tookS = S.RIDE, offS = 0;
  for (const l of m.lifts) add('LIFT', `lift ${l.no}`, d.at[`lift ${l.no}`]);
  if (m.kind === 'RIDE') for (const k of [...seatsOf(net, m.no), ...m.empty]) add(d.now[k] ? 'JET' : 'EMPTY', k, d.at[k]);
  else {
    const isBelow = m.from === 'hangar' || m.to === 'hangar', jet = m.from === 'hangar' ? d.at[`jet ${id}`] : d.at[m.from], barS = isBelow ? 0 : S.BAR; add('JET', m.from, { t: jet.t + barS, by: jet.by }); for (const k of m.empty) add('EMPTY', k, d.at[k]); tookS = S.BELOW;
    if (!isBelow) { const a = spot(net, m.from).at[m.type], b = spot(net, m.to).at[m.type]; tug = d.tugs.map(g => ({ ...g, thereS: g.t + S.TUG * far(g, a) })).sort((x, y) => x.thereS - y.thereS)[0]; add('TUG', `tug ${tug.no}`, { t: tug.thereS + barS, by: tug.by }); tookS = S.TOW + S.PER_M * far(a, b); offS = S.OFF; }
  }
  const last = needs.reduce((x, n) => (n.t > x.t + 1e-9 ? n : x)); return { needs, last, startS: last.t, endS: last.t + tookS, freeS: last.t + tookS + offS, tug };
}
export function play(net, d, m, id = can(m, d.now)[0]?.id) {
  const q = asks(net, d, m, id), by = d.log.length, at = { ...d.at }, now = make(m, d.now, id), end = { t: q.freeS, by }; let tugs = d.tugs;
  if (m.kind === 'RIDE') for (const k of [`lift ${m.no}`, ...seatsOf(net, m.no), ...m.empty]) at[k] = end; // whoever wants onto it waits for the ride
  else { if (m.from === 'hangar') delete at[`jet ${id}`]; else at[m.from] = { t: q.startS + S.OUT, by }; at[m.to === 'hangar' ? `jet ${id}` : m.to] = end; if (q.tug) { const b = spot(net, m.to).at[m.type]; tugs = tugs.map(g => (g.no === q.tug.no ? { no: g.no, f: b.f, r: b.r, ...end } : g)); } }
  return { now, at, tugs, log: [...d.log, { key: m.key, id, startS: q.startS, endS: q.endS, freeS: q.freeS, by: q.last.by, why: q.last.why, tug: q.tug?.no ?? null, no: m.no }] };
}
export const endS = (d) => Math.max(0, ...d.log.map(x => x.freeS));
export function critical(d) { const path = []; if (!d.log.length) return path; let i = d.log.reduce((b, x, n) => (x.freeS > d.log[b].freeS + 1e-9 ? n : b), 0); while (i >= 0) { path.unshift(i); i = d.log[i].by; } return path; }
