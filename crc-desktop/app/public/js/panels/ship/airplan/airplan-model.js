'use strict';

// What AIR PLAN shows and sends. Pure.
//   shownWindow(look, picked)   the window under the strip: the picked one, else the next one
//   tankersOf(w)                how many recovery tankers it gets
//   troubleOf(look, w)          what keeps it from being as asked, or ''
//   movedTo(look, asked)        the start a window got that was asked for another (asked: { id, at, minutes, was, isLength, isSeen }): a time; null: not said yet, false: as asked
//   nextEvent(look) -> [text]   the two windows of another event: a launch, and the recovery of the same jets after the launch of the next; none when
//                               they lie farther ahead than a time of day can say
//   chartOf(look, { drag, asked }) -> what the strip draws, in minutes from its left edge; `asked` is where a window was let go, drawn there until the server
//                               has said where it goes, and `isNew` one whose start the ship is still working out

import { endOf, isRunning } from '../ship-reads.js';
import { hhmm } from '../values.js';

const MINUTE_MS = 60_000;
/** An event every 90 minutes, landed 110 after its launch: cyclic operations (approved mockup). */
const CYCLE = 90, LANDS_AFTER = 110, FIRST_IN = 30, STEP = 5;
const LATE_MIN = 0.5, SOON_MIN = 30;
const FARTHEST = 11.5 * 60; // the server reads a time as the nearest one: within twelve hours
const PAST = 15, SPAN = 360, RULE = 30;
const MINUTES = { least: 5, most: 90 };

export const NAMES = { LAUNCH: 'LAUNCH', RECOVERY: 'RECOVERY', BOTH: 'LAUNCH AND RECOVERY' };
export const LANDS = ['RECOVERY', 'BOTH'];
export const LAUNCHES = ['LAUNCH', 'BOTH'];

export const shownWindow = (look, picked) => look.windows.find(w => w.id === picked) ?? look.windows[0] ?? null;
export const planOf = (look, w) => look.steering?.windows[w.id] ?? null;
/** When it really begins and ends, as planned. */
/** It was just given its start and the ship works out whether she can be ready; one nobody steers never says. */
export const isSettling = (look, w) => w.isNew === true && Boolean(look.steering);
export const startOf = (look, w) => w.openedAt ?? (isSettling(look, w) ? null : planOf(look, w)?.startAt) ?? w.startAt;
export const legOf = (look, w) => look.steering?.legs.find(l => l.windows.includes(w.id)) ?? null;

export function troubleOf(look, w) {
  if (look.facts.shipOrder.state === 'MANUAL') return w.startAt - look.now < SOON_MIN * MINUTE_MS ? 'MANUAL STEERING' : '';
  if (!look.steering?.track.length) return '';
  const plan = planOf(look, w);
  if (!plan || plan.leg === null) return isRunning(w) ? '' : 'NO TRACK';
  if (plan.lateMin >= LATE_MIN && !w.asap && !isSettling(look, w)) return `NOW ${hhmm(plan.startAt)}, PLANNED ${hhmm(w.startAt)}`;
  if (plan.cutMin >= LATE_MIN) return `SHORT ${Math.ceil(plan.cutMin)}`;
  return look.picture.windows[w.id]?.isRight === false ? 'WIND OUT OF LIMITS' : '';
}

export function movedTo(look, asked) {
  const w = look.windows.find(x => x.id === asked.id);
  if (!w) return false;
  if (isSettling(look, w)) { asked.isSeen = true; return null; }
  if (w.minutes !== asked.minutes) return null;
  if (asked.isLength) return false;
  if (!asked.isSeen && w.startAt === asked.was) return null;
  if (Math.abs(startOf(look, w) - w.startAt) > MINUTE_MS) return null; // her route follows its start: not here yet
  return Math.abs(w.startAt - asked.at) >= MINUTE_MS ? w.startAt : false;
}

const NO_TANKER = { NO_LAUNCH: 'NO LAUNCH BEFORE IT', NO_CATAPULT: 'NO CATAPULT FREE', NO_WAY: 'NO WAY TO A CATAPULT', NONE_LEFT: 'NONE LEFT', NO_SPOT: 'NO SPOT ON DECK', LOST_ON_DECK: 'LOST ON DECK' };
/** What crc-sync says a window will lack: a deck that is ready, a tanker that can take off. */
function lacksOf(look, w) {
  const late = look.picture.deck?.late?.find(l => l.window === w.id), missing = (look.tankers?.missing ?? []).filter(m => m.window === w.id);
  return [...(late ? [`DECK READY ${hhmm(late.readyAt)}`] : []), ...missing.map(m => `TANKER: ${NO_TANKER[m.why] ?? 'NOT ON DECK'}`)];
}

export function planAlarms(look) {
  const isOut = look.running && look.picture.motion?.isWindAlarm;
  const windows = look.windows.flatMap(w => [troubleOf(look, w), ...lacksOf(look, w)].filter(text => text !== '').map(text => ({ v: w.id, text: `${NAMES[w.kind]} ${w.label} ${text}` })));
  return [...(isOut ? [{ text: 'WIND OUT OF LIMITS', isRed: true }] : []), ...windows].slice(0, 5);
}

const roundUp = (ms) => Math.ceil(ms / (STEP * MINUTE_MS)) * STEP * MINUTE_MS;

export function nextEvent(look) {
  const { windows } = look.facts.airPlan.values;
  const event = Math.max(0, ...windows.map(w => w.event ?? 0)) + 1;
  const last = look.windows.filter(w => w.kind !== 'RECOVERY').at(-1);
  const launch = Math.max(roundUp(look.now + FIRST_IN * MINUTE_MS), last ? roundUp(last.startAt + CYCLE * MINUTE_MS) : 0);
  if (launch + LANDS_AFTER * MINUTE_MS > look.now + FARTHEST * MINUTE_MS) return [];
  return [`WIN LAUNCH ${hhmm(launch)} E${event}`, `WIN RECOVERY ${hhmm(launch + LANDS_AFTER * MINUTE_MS)} E${event}`];
}

/** `1430` as a time, the nearest one to now; null when it is none, over, or too far ahead to be said. */
export function readTime(typed, now) {
  if (!/^([01]\d|2[0-3])[0-5]\d$/.test(typed)) return null;
  const at = new Date(now);
  at.setUTCHours(Number(typed.slice(0, 2)), Number(typed.slice(2)), 0, 0);
  const days = [-1, 0, 1].map(d => at.getTime() + d * 24 * 60 * MINUTE_MS).filter(t => t >= now - MINUTE_MS && t <= now + FARTHEST * MINUTE_MS);
  return days.length ? days.sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0] : null;
}
export const readMinutes = (t) => (/^\d{1,2}$/.test(t) && Number(t) >= MINUTES.least && Number(t) <= MINUTES.most ? Number(t) : null);

/** What a drag has made of a window: its start and minutes, in steps of five. */
export function dragged({ at, minutes, by, isEdge, least }) {
  const step = (m) => Math.round(m / STEP) * STEP;
  return isEdge ? { at, minutes: Math.max(least, Math.min(MINUTES.most, step(minutes + by))) }
    : { at: Math.round((at + by * MINUTE_MS) / (STEP * MINUTE_MS)) * STEP * MINUTE_MS, minutes };
}
export const leastMinutes = (look, w) => (isRunning(w) ? Math.max(MINUTES.least, Math.ceil((look.now - w.openedAt) / MINUTE_MS / STEP) * STEP) : MINUTES.least);

export const CHART_MINUTES = SPAN;

export function chartOf(look, { picked = null, drag = null, asked = null } = {}) {
  const from = look.now - PAST * MINUTE_MS, minute = (ms) => (ms - from) / MINUTE_MS;
  const first = Math.ceil(from / (RULE * MINUTE_MS)) * RULE * MINUTE_MS;
  const hours = Array.from({ length: SPAN / RULE + 1 }, (_, i) => first + i * RULE * MINUTE_MS).filter(t => minute(t) < SPAN).map(t => ({ at: minute(t), text: hhmm(t) }));
  const inView = (s) => minute(s.toAt) > 0 && minute(s.fromAt) < SPAN;
  const way = (look.steering?.track ?? []).filter(inView).map(s => ({ from: Math.max(0, minute(s.fromAt)), to: Math.min(SPAN, minute(s.toAt)), isTurn: s.turn !== null, courseDeg: s.magneticDeg }));
  const windows = look.windows.map((w) => {
    const mine = asked?.id === w.id ? asked : null, start = mine?.at ?? startOf(look, w);
    return { id: w.id, label: w.label, at: minute(start), minutes: mine?.minutes ?? (endOf({ ...w, startAt: start }) - start) / MINUTE_MS, text: hhmm(start), isRunning: isRunning(w), isBad: troubleOf(look, w) !== '',
      isPicked: w.id === picked, isGone: drag?.id === w.id, isNew: isSettling(look, w) || mine !== null };
  });
  const sunset = look.picture.sunsetAt === null ? null : minute(look.picture.sunsetAt);
  const ghost = drag && dragged(drag);
  return { hours, way, windows: windows.filter(w => w.at < SPAN), beyond: windows.filter(w => w.at >= SPAN).length, now: PAST, sunset: sunset > 0 && sunset < SPAN ? sunset : null,
    ghost: ghost && { at: minute(ghost.at), minutes: ghost.minutes, text: drag.isEdge ? String(ghost.minutes) : hhmm(ghost.at) } };
}
