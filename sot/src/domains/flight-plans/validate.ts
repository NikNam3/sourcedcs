// The dd1801 item's body checks (DES-SSOT-P04 §5.1). A filed plan gets the field rules sourcedcs-web's
// routes/fpl1801.js POST had, verbatim: the same lengths, upper-casing, defaults and required fields. The SOT sets
// id, submittedAt and status in apply, so a body's values for them are ignored. An amend (DES-V26 §3) carries a
// plan checked the same way and the id it replaces; apply keeps the stored filer and filing time. A status op
// (crc-sync's, status.ts) carries the id and one of the statuses crc-sync sends.

import { isSentStatus, PLAN_OPS, SENT_STATUSES, type SentStatus } from './status.ts';

export type FiledPlan = Record<string, unknown> & { aircraftId: string; submittedBy: { sub: string; name: string } };

export type FlightPlanChange =
  | { op: 'file'; plan: FiledPlan }
  | { op: 'amend'; id: number; plan: FiledPlan }
  | { op: 'delete'; id: number }
  | { op: 'status'; id: number; status: SentStatus };

type Checked = { ok: true; value: FlightPlanChange } | { ok: false; detail: string };

// JavaScript truthiness, which the route's checks used.
const truthy = (value: unknown): boolean => Boolean(value);

// store.js's sanitizeStr, as the route used it.
function str(value: unknown, maxLen: number): string {
  return String(truthy(value) ? value : '')
    .trim()
    .slice(0, maxLen);
}

const upper = (value: unknown, maxLen: number): string => str(value, maxLen).toUpperCase();
const orDefault = (value: string, fallback: string): string => (value === '' ? fallback : value);

// 'a', 'b' or 'c'
const quotedList = (words: readonly string[]): string =>
  words
    .map((word) => `'${word}'`)
    .join(', ')
    .replace(/, ([^,]*)$/, ' or $1');

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

// Parses DOF/YYMMDD from field 18 (otherInfo) as a UTC date, or null when there is none.
export function parseDof(otherInfo: string): Date | null {
  const m = /\bDOF\/(\d{2})(\d{2})(\d{2})\b/i.exec(otherInfo);
  if (m === null) return null;
  const [, yy = '', mm = '', dd = ''] = m;
  return new Date(Date.UTC(2000 + parseInt(yy, 10), parseInt(mm, 10) - 1, parseInt(dd, 10)));
}

// parseInt(x, 10) || 1: NaN and 0 are 1.
function count(value: unknown): number {
  const n = parseInt(String(value), 10);
  return Number.isNaN(n) || n === 0 ? 1 : n;
}

function checkPlan(b: Record<string, unknown>): { ok: true; plan: FiledPlan } | { ok: false; detail: string } {
  const aircraftId = upper(b.aircraftId, 7);
  if (aircraftId === '') return { ok: false, detail: 'Field 7 (Aircraft Identification) is required.' };
  if (!truthy(b.depAerodrome)) return { ok: false, detail: 'Field 13 (Departure Aerodrome) is required.' };
  if (!truthy(b.destAerodrome)) return { ok: false, detail: 'Field 16 (Destination Aerodrome) is required.' };
  const by = b.submittedBy;
  if (!isObject(by) || typeof by.sub !== 'string' || typeof by.name !== 'string') {
    return { ok: false, detail: 'plan.submittedBy must be { sub: string, name: string }' };
  }
  const plan: FiledPlan = {
    submittedBy: { sub: by.sub, name: by.name },
    aircraftId,
    flightRules: orDefault(upper(b.flightRules, 1), 'I'),
    typeOfFlight: orDefault(upper(b.typeOfFlight, 1), 'M'),
    numAircraft: Math.max(1, Math.min(99, count(b.numAircraft))),
    aircraftType: upper(b.aircraftType, 4),
    wtc: orDefault(upper(b.wtc, 1), 'M'),
    equipment: upper(b.equipment, 64),
    transponder: upper(b.transponder, 8),
    depAerodrome: upper(b.depAerodrome, 4),
    depTime: str(b.depTime, 4),
    speedUnit: upper(b.speedUnit, 1),
    speedValue: str(b.speedValue, 4),
    levelUnit: upper(b.levelUnit, 1),
    levelValue: str(b.levelValue, 4),
    route: upper(b.route, 1000),
    destAerodrome: upper(b.destAerodrome, 4),
    eet: str(b.eet, 4),
    altn1: upper(b.altn1, 4),
    altn2: upper(b.altn2, 4),
    otherInfo: upper(b.otherInfo, 500),
    worldTour: Boolean(b.worldTour),
    liveStreaming: Boolean(b.liveStreaming),
    endurance: str(b.endurance, 4),
    pob: str(b.pob, 8),
    pic: upper(b.pic, 56),
    fplMessage: str(b.fplMessage, 2000),
  };
  return { ok: true, plan };
}

function checkId(id: unknown): id is number {
  return typeof id === 'number' && Number.isInteger(id) && id >= 1;
}

export function validateFlightPlanChange(body: unknown): Checked {
  if (!isObject(body)) return { ok: false, detail: 'body must be an object' };
  if (body.op === 'file' || body.op === 'amend') {
    const { id } = body;
    if (body.op === 'amend' && !checkId(id)) return { ok: false, detail: 'id must be a positive integer' };
    if (!isObject(body.plan)) return { ok: false, detail: 'plan must be an object' };
    const checked = checkPlan(body.plan);
    if (!checked.ok) return checked;
    if (body.op === 'file') return { ok: true, value: { op: 'file', plan: checked.plan } };
    return { ok: true, value: { op: 'amend', id: id as number, plan: checked.plan } };
  }
  if (body.op === 'delete') {
    const { id } = body;
    if (!checkId(id)) return { ok: false, detail: 'id must be a positive integer' };
    return { ok: true, value: { op: 'delete', id } };
  }
  if (body.op === 'status') {
    const { id, status } = body;
    if (!checkId(id)) return { ok: false, detail: 'id must be a positive integer' };
    if (!isSentStatus(status)) return { ok: false, detail: `status must be ${quotedList(SENT_STATUSES)}` };
    return { ok: true, value: { op: 'status', id, status } };
  }
  return { ok: false, detail: `op must be ${quotedList(PLAN_OPS)}` };
}
