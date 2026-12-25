// A published approach's checks (docs/adr/0216). The key is <ICAO>/<runway>/<type>, with the chart's letter where it has one
// (`TAC-Z`). One record is one chart, and a chart may hold more than one procedure (HI and LO, JO 7110.65 4-8-1 a 1 b): each
// is a start of its own, and they share the final course and the missed approach. Courses are magnetic and altitudes feet
// above the sea, both as printed; places are what an aircraft is flown by. `geometry.ts` checks that they fit together.

import { type Checked, fail, isInteger, isObject, unknownKey } from '../checks.ts';
import { isCycleDate, isSource } from '../publication.ts';
import { geometryProblem } from './geometry.ts';

type Place = { lat: number; lon: number };
export type Hold = { course: number; turns: 'L' | 'R'; legNm: number | null; minFt: number; maxFt: number | null };
/** `minFt` at the fix or above it; on the way to the next one that one's. */
export type Fix = Place & { fix: string; minFt: number };
export type Start = Fix & {
  name: 'HI' | 'LO' | null; // null: the chart has one procedure
  maxFt: number | null;
  arcNm: number | null; // about the navaid, the shorter way round, to the first fix of the final course
  hold: Hold | null;
};
export type Approach = {
  navaid: (Place & { name: string }) | null;
  course: number;
  starts: Start[];
  final: Fix[]; // from the first fix on the final course, in the order flown
  faf: string; // one of them
  missedAt: Place & { fix: string }; // the missed approach point
  descent: { angleDeg: number; tchFt: number } | null; // the glideslope of an ILS, else the published descent angle
  thresholdFt: number;
  missed: Place & { climbFt: number; fix: string; hold: Hold | null }; // straight on, then to the fix
  source: string;
  cycle: string;
};

const KEY_RE = /^[A-Z][A-Z0-9]{3}\/\d{2}[LRC]?\/(ILS|LOC|TAC|VR|NDB|RNAV|GPS|BC|FMS)(-[A-Z])?$/;
const NAME_RE = /^[A-Z][A-Z0-9]{1,4}$/;
const START_NAMES: readonly unknown[] = ['HI', 'LO', null];
const KEYS = {
  approach: [
    'navaid',
    'course',
    'starts',
    'final',
    'faf',
    'missedAt',
    'descent',
    'thresholdFt',
    'missed',
    'source',
    'cycle',
  ],
  navaid: ['name', 'lat', 'lon'],
  start: ['name', 'fix', 'lat', 'lon', 'minFt', 'maxFt', 'arcNm', 'hold'],
  fix: ['fix', 'lat', 'lon', 'minFt'],
  missedAt: ['fix', 'lat', 'lon'],
  descent: ['angleDeg', 'tchFt'],
  missed: ['climbFt', 'fix', 'lat', 'lon', 'hold'],
  hold: ['course', 'turns', 'legNm', 'minFt', 'maxFt'],
} as const;

const isNumber = (v: unknown, lo: number, hi: number): boolean =>
  typeof v === 'number' && Number.isFinite(v) && v >= lo && v <= hi;
const isName = (v: unknown): boolean => typeof v === 'string' && NAME_RE.test(v);
const isCourse = (v: unknown): boolean => isInteger(v, 1) && v <= 360;
const isFt = (v: unknown): boolean => isInteger(v, -1500) && v <= 45000;

/** What is wrong with `value` at `at`, by the first test it fails, or null. */
function objectProblem(
  at: string,
  value: unknown,
  keys: readonly string[],
  tests: Record<string, (v: unknown) => boolean>,
): string | null {
  if (!isObject(value)) return `${at} must be an object of ${keys.join(', ')}`;
  const extra = Object.keys(value).find((k) => !keys.includes(k));
  if (extra !== undefined) return `${at} has an unknown key ${extra}`;
  const wrong = Object.entries(tests).find(([k, fits]) => !fits(value[k]));
  return wrong === undefined ? null : `${at}.${wrong[0]} does not fit: ${JSON.stringify(value[wrong[0]])}`;
}

const PLACE = { lat: (v: unknown) => isNumber(v, -90, 90), lon: (v: unknown) => isNumber(v, -180, 180) };

function holdProblem(at: string, value: unknown): string | null {
  if (value === null) return null;
  const problem = objectProblem(at, value, KEYS.hold, {
    course: isCourse,
    turns: (v) => v === 'L' || v === 'R',
    legNm: (v) => v === null || isNumber(v, 1, 30),
    minFt: isFt,
    maxFt: (v) => v === null || isFt(v),
  });
  if (problem !== null) return problem;
  const { minFt, maxFt } = value as Hold;
  return maxFt !== null && maxFt < minFt ? `${at}.maxFt is below its minFt` : null;
}

function startProblem(at: string, value: unknown): string | null {
  const problem = objectProblem(at, value, KEYS.start, {
    name: (v) => START_NAMES.includes(v),
    fix: isName,
    ...PLACE,
    minFt: isFt,
    maxFt: (v) => v === null || isFt(v),
    arcNm: (v) => v === null || isNumber(v, 5, 30),
  });
  if (problem !== null) return problem;
  const { minFt, maxFt, hold } = value as Start;
  if (maxFt !== null && maxFt < minFt) return `${at}.maxFt is below its minFt`;
  return holdProblem(`${at}.hold`, hold);
}

function listProblem(
  at: string,
  value: unknown,
  problemOf: (at: string, item: unknown) => string | null,
): string | null {
  if (!Array.isArray(value) || value.length === 0) return `${at} must be a list with at least one entry`;
  for (const [i, item] of value.entries()) {
    const problem = problemOf(`${at}[${String(i)}]`, item);
    if (problem !== null) return problem;
  }
  return null;
}

/** The first thing wrong with the shape, or null. */
function shapeProblem(record: Record<string, unknown>): string | null {
  const { navaid, course, starts, final, faf, missedAt, descent, thresholdFt, missed, source, cycle } = record;
  if (!isCourse(course)) return 'course must be a whole number from 1 to 360';
  if (!isFt(thresholdFt)) return 'thresholdFt must be whole feet above the sea';
  if (!isSource(source)) return 'source must be 2 to 20 capital letters, digits or hyphens, a letter first';
  if (!isCycleDate(cycle)) return 'cycle must be a date, YYYY-MM-DD';
  return (
    (navaid === null ? null : objectProblem('navaid', navaid, KEYS.navaid, { name: isName, ...PLACE })) ??
    listProblem('starts', starts, startProblem) ??
    listProblem('final', final, (at, v) => objectProblem(at, v, KEYS.fix, { fix: isName, ...PLACE, minFt: isFt })) ??
    ((final as Fix[]).some(({ fix }) => fix === faf) ? null : 'faf must name a fix of final') ??
    objectProblem('missedAt', missedAt, KEYS.missedAt, { fix: isName, ...PLACE }) ??
    (descent === null
      ? null
      : objectProblem('descent', descent, KEYS.descent, {
          angleDeg: (v) => isNumber(v, 2, 7),
          tchFt: (v) => isNumber(v, 20, 120),
        })) ??
    objectProblem('missed', missed, KEYS.missed, { climbFt: isFt, fix: isName, ...PLACE }) ??
    holdProblem('missed.hold', (missed as Record<string, unknown>)['hold'])
  );
}

export function validateApproach(key: string, record: Record<string, unknown>): Checked<Approach> {
  if (!KEY_RE.test(key)) return fail('key must be <ICAO>/<runway>/<type>, as LTAG/23/TAC or LTAG/23/TAC-Z');
  const extra = unknownKey(record, KEYS.approach);
  if (extra !== undefined) return fail(extra);
  const problem = shapeProblem(record);
  if (problem !== null) return fail(problem);
  const approach = record as Approach;
  if (key.includes('/ILS') && approach.descent === null) return fail('an ILS needs its glideslope in descent');
  const apart = geometryProblem(approach);
  return apart === null ? { ok: true, value: approach } : fail(apart);
}
