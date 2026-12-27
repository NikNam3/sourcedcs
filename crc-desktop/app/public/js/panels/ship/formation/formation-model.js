'use strict';

// What FORMATION shows and sends. Pure.
//   Draft   { [escort]: [bearing right of the course for flying, NM] }   stations set here and not sent yet
//   rowsOf(look, drafts) -> [{ id, at, station, offNm, isAway, isInWay, isGuard, isMoved, isSeen, state, minutes }]
//     at       { bearingDeg, nm, headingDeg } true, null when it is not seen · station { bearingDeg, nm } the draft's, else the ordered one, or null
//     isInWay  on a path of jets: where it is while the deck is open, else where it belongs
//   problemOf(look, drafts, id)    why the server would refuse this one, by the numbers it sent, or ''
//   wordsOf(drafts)                one line for all of them

const RAD = Math.PI / 180;
const IN_STATION = 'IN_STATION';

const norm = (deg) => ((deg % 360) + 360) % 360;
const xy = ([deg, nm]) => [nm * Math.sin(deg * RAD), nm * Math.cos(deg * RAD)];
export function apartNm(a, b) {
  const [[ax, ay], [bx, by]] = [xy(a), xy(b)];
  return Math.hypot(ax - bx, ay - by);
}

export const axisOf = (look) => look.picture.formation?.axisDeg ?? null;
export const guardOf = (look) => look.facts.shipOrder.values.guard;

export function rowsOf(look, drafts) {
  const seen = new Map(look.picture.escorts.map(e => [e.id, e])), axis = axisOf(look), guard = guardOf(look);
  return (look.steering?.escorts ?? []).map(({ id }) => {
    const { at = null, station: ordered = null, isInWay = false, state = null, minutes = null } = seen.get(id) ?? {};
    const draft = drafts[id], station = draft && axis !== null ? { bearingDeg: norm(axis + draft[0]), nm: draft[1] } : ordered;
    const offNm = at && station ? apartNm([at.bearingDeg, at.nm], [station.bearingDeg, station.nm]) : null;
    return { id, at, station, offNm, isAway: state !== null && state !== IN_STATION, isInWay: look.running ? isInWay : ordered?.isInWay ?? false,
      isGuard: guard === id, isMoved: Boolean(draft), isSeen: at !== null, state, minutes };
  });
}

/** Every station as it would be, but the plane guard's, who is not at its own. */
function stationsWith(look, drafts) {
  const all = { ...look.steering.stations, ...drafts }, guard = guardOf(look);
  return Object.entries(all).filter(([id]) => id !== guard || drafts[id]);
}

export function problemOf(look, drafts, id) {
  const { min, max, apartNm: least } = look.steering.stationNm, mine = drafts[id];
  if (mine[1] < min) return `UNDER ${min} NM FROM ${look.id}`;
  if (mine[1] > max) return `OVER ${max} NM FROM ${look.id}`;
  const near = stationsWith(look, drafts).find(([other, station]) => other !== id && apartNm(mine, station) < least);
  return near ? `UNDER ${least} NM FROM ${near[0]}` : '';
}
export const problemsOf = (look, drafts) => Object.fromEntries(Object.keys(drafts).map(id => [id, problemOf(look, drafts, id)]).filter(([, p]) => p));

export const wordsOf = (drafts) => `STN ${Object.entries(drafts).map(([id, [deg, nm]]) => `${id} ${String(deg).padStart(3, '0')}/${nm}`).join(' ')}`;

/** A station from where it was put on the board: whole degrees and tenths, as it can be said. */
export const draftAt = (look, bearingDeg, nm) => [Math.round(norm(bearingDeg - axisOf(look))) % 360, Math.round(nm * 10) / 10];

export function formationsOf(look) {
  const fixed = Object.keys(look.steering?.formations ?? {}), saved = Object.keys(look.facts.ownFormations.values.saved);
  const name = look.steering?.formation ?? null;
  return { fixed, saved: saved.filter(n => !fixed.includes(n)), name, isOwn: name !== null && !fixed.includes(name) };
}

export const readBearing = (t) => (/^\d{1,3}$/.test(t) && Number(t) >= 1 && Number(t) <= 360 ? Number(t) : null);
export const readRange = (t) => (/^\d{1,2}(\.\d)?$/.test(t) ? Number(t) : null);
export const readName = (t) => (/^[A-Z0-9][A-Z0-9_-]{0,11}$/.test(t) ? t : null);

export function formationAlarms(look, rows) {
  const away = rows.filter(r => r.isInWay), lost = rows.filter(r => r.state === 'LOST');
  const names = (list) => (list.length > 2 ? `${list.length} SHIPS` : list.map(r => r.id).join(', '));
  const next = look.windows.find(w => w.openedAt === null), late = next && rows.some(r => r.isAway && r.minutes !== null && look.now + r.minutes * 60_000 > next.startAt);
  return [
    away.length > 0 && { text: `${names(away)} IN LANE`, isRed: look.running !== null },
    lost.length > 0 && { text: `${names(lost)} LOST` },
    late && !look.running && { text: 'NOT FORMED BY', at: next.startAt },
  ].filter(Boolean);
}
