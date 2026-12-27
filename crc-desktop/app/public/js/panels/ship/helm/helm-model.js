'use strict';

// What HELM shows and what its keys send. Pure.
//   ordersOf(look, ui) -> { courseDeg, kt, isTyped }    what she is steered to now; while the officer turns the keys, what they have reached
//   pressed({ look, want, a, v }) -> { want } | { text } | null    a key's effect: another course or speed to order, or words for the server
//   wordsOf(want, look) -> the line for the server
// Under TRACK CONTROL the keys are off. By hand a course is ordered as the keys come to rest, not at each press.

const FASTEST = 30, SLOWEST = 5;
export const ENGINE = [['FLANK', 25], ['FULL', 20], ['STD', 15], ['2/3', 10], ['1/3', 5]];

export const isByHand = (look) => look.facts.shipOrder.state === 'MANUAL';
const compass = (deg) => (Math.round(deg) + 359) % 360 + 1;
const speed = (kt) => Math.max(SLOWEST, Math.min(FASTEST, Math.round(kt)));

/** The course and speed in force: by hand as ordered, else the planner's. */
export function inForce(look) {
  const { courseDeg, kt } = isByHand(look) ? look.facts.shipOrder.values : look.picture.ordered ?? { courseDeg: null, kt: null };
  return { courseDeg: courseDeg === null ? null : compass(courseDeg), kt: kt === null ? null : Math.round(kt) };
}

/** What she keeps when she is taken by hand: what is in force, else (no plan, as without a wind) how she sails; {} when nobody knows. */
export function kept(look) {
  const { courseDeg, kt } = inForce(look), { at } = look.picture;
  if (courseDeg !== null && kt !== null) return { courseDeg, kt };
  return at ? { courseDeg: compass(at.headingDeg), kt: speed(at.kt) } : {};
}

export const ordersOf = (look, want) => ({ ...inForce(look), ...want, isTyped: want !== null });

export const engineOf = (kt) => (kt === null ? null : (ENGINE.findLast(([, most]) => kt <= most) ?? ENGINE[0])[1]);

/** What is not said stands. The deck was asked about when she was taken by hand. */
export function wordsOf({ courseDeg, kt }, { isConfirmed = false } = {}) {
  const course = courseDeg === undefined ? '' : String(courseDeg).padStart(3, '0');
  return `HELM ${course}${kt === undefined ? '' : `/${kt}`}${isConfirmed ? ' CFM' : ''}`;
}

export function pressed({ look, want, a, v }) {
  if (!isByHand(look)) return null;
  const now = ordersOf(look, want);
  const to = (more) => ({ ...want, ...more });
  if (a === 'crs' && now.courseDeg !== null) return to({ courseDeg: compass(now.courseDeg + Number(v)) });
  if (a === 'kt' && now.kt !== null) return to({ kt: speed(now.kt + Number(v)) });
  if (a === 'eng') return to({ kt: Number(v) });
  if (a === 'wind' && look.picture.intoWind) return { courseDeg: compass(look.picture.intoWind.courseDeg), kt: speed(look.picture.intoWind.kt) };
  return null;
}

export const readCourse = (t) => (/^\d{1,3}$/.test(t) && Number(t) >= 1 && Number(t) <= 360 ? Number(t) : null);
export const readSpeed = (t) => (/^\d{1,2}$/.test(t) && Number(t) >= SLOWEST && Number(t) <= FASTEST ? Number(t) : null);

/** The part of her way she is on. */
const legNow = (look) => look.steering?.track.find(s => s.toAt > look.now) ?? null;
export const turnNow = (look) => legNow(look)?.turn ?? null;
/** When she is on the ordered course; null when that is not known. */
export function steadyAt(look) {
  const s = look.steering?.track.find(x => x.turn === null && x.toAt > look.now);
  return s ? Math.max(s.fromAt, look.now) : null;
}
/** The turns still to come, each with the speed after it. */
export function turnsAhead(look, most) {
  const track = look.steering?.track ?? [];
  return track.map((s, i) => ({ ...s, ktAfter: track[i + 1]?.kt ?? null })).filter(s => s.turn !== null && s.fromAt > look.now).slice(0, most);
}

const SOON_MS = 15 * 60_000;
const NEXT_MS = 30 * 60_000;
const WHY = { NO_WAY: 'TRACK CONTROL FAILED, STEER BY HAND', EDGE: 'TRACK CONTROL OFF AT THE EDGE OF THE AREA' };

export function helmAlarms(look) {
  const { shipOrder } = look.facts, { motion } = look.picture;
  const next = look.windows.find(w => w.openedAt === null) ?? null;
  const edgeMs = look.steering?.edgeAt === null || !look.steering ? null : look.steering.edgeAt - look.now;
  return [
    motion?.state === 'LOST' && { text: 'SHIP NOT SEEN', isRed: true },
    !look.steering && { text: 'NOT STEERED FROM HERE' },
    WHY[shipOrder.values.why] && { text: WHY[shipOrder.values.why], isRed: true },
    motion?.isWindAlarm && { text: 'WIND OUT OF LIMITS', isRed: true },
    edgeMs !== null && edgeMs < SOON_MS && { text: edgeMs <= 0 ? 'OUTSIDE AREA' : 'SEA ROOM', until: edgeMs > 0 ? edgeMs : null, isRed: true },
    isByHand(look) && next && next.startAt - look.now < NEXT_MS && { text: `${next.kind} ${next.label}`, at: next.startAt },
  ].filter(Boolean);
}
