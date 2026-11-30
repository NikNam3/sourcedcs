'use strict';
import { _syncAuthHeaders } from '../../sync.js';

// Client-side glue for the CreateStrip flight-plan pre-fill — calls
// crc-sync's GET /api/flight-plan-lookup/:callsign (crc-sync/src/efsp/
// flight-plan-lookup.js) via app/server.js's local reverse-proxy, same
// pattern airport-selector.js/aprt-panel.js already use for /api/apt-
// weather and /api/atis-transmit: a relative same-origin path, the bearer
// token attached via sync.js's _syncAuthHeaders(), never crc-sync's URL or
// token handled directly by the renderer.
//
// Never throws and never leaves CreateStrip waiting indefinitely — every
// failure (network error, non-2xx, malformed body, or the bounded client-
// side timeout below) resolves {found:false}, mirroring the server-side
// module's own "never blocks Strip creation" contract exactly.

export const FLIGHT_PLAN_LOOKUP_CLIENT_TIMEOUT_MS = 4000;

// crc-sync's lookup reason when it holds no SOT answer (crc-sync/src/efsp/flight-plan-lookup.js).
const LOOKUP_UNAVAILABLE = 'flight plans unavailable';

/**
 * @param {string} callsign
 * @param {{fetchImpl?:typeof fetch, timeoutMs?:number, authHeaders?:()=>object}} [opts] — injectable for tests
 * @returns {Promise<{found:true, seed:object, old?:true, asOf?:string}|{found:false, unavailable?:true}>} never throws.
 *   `old` and `asOf` come with a plan from an answer crc-sync kept while the SOT was unreachable; `unavailable` means
 *   crc-sync has no answer at all, so a missing plan says nothing (docs/wip/DES-SSOT-P04.md §5.3)
 */
export async function lookupFlightPlanClient(callsign, opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs ?? FLIGHT_PLAN_LOOKUP_CLIENT_TIMEOUT_MS;
  const authHeaders = opts.authHeaders || _syncAuthHeaders;

  if (!callsign || typeof callsign !== 'string') return { found: false };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl(`/api/flight-plan-lookup/${encodeURIComponent(callsign)}`, {
      headers: authHeaders(), signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.json().catch(() => null);
      return body && body.reason === LOOKUP_UNAVAILABLE ? { found: false, unavailable: true } : { found: false };
    }
    const data = await res.json();
    if (!data || data.found !== true || !data.seed || typeof data.seed !== 'object') return { found: false };
    return data.old === true ? { found: true, seed: data.seed, old: true, asOf: data.asOf } : { found: true, seed: data.seed };
  } catch (err) {
    console.warn('[efsp] flight-plan lookup failed or unavailable — proceeding with a blank Strip:', err.message);
    return { found: false };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * An old answer's time in Zulu, for the grey "as of" lines.
 * @param {string} asOf ISO time
 * @returns {string} `as of hh:mmZ`, or `time unknown`
 */
export function asOfZulu(asOf) {
  const d = new Date(asOf);
  if (!asOf || Number.isNaN(d.getTime())) return 'time unknown';
  const two = (n) => String(n).padStart(2, '0');
  return `as of ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}Z`;
}

/**
 * The CreateStrip note for a plan from an old answer: the answer's time in Zulu.
 * @param {string} asOf ISO time
 * @returns {string}
 */
export function filedPlanAsOfNote(asOf) {
  const when = asOfZulu(asOf);
  return when === 'time unknown' ? 'filed plan, time unknown' : `filed plan ${when}`;
}

export const FLIGHT_PLAN_LIST_CLIENT_TIMEOUT_MS = 4000;

const LIST_UNAVAILABLE = Object.freeze({ plans: [], old: false, asOf: null, unavailable: true });

/**
 * Fetches the ops-filed queue: every currently-filed DD1801 plan crc-sync holds from the SOT (GET /api/flight-plan-list,
 * crc-sync/src/efsp/flight-plan-lookup.js's list()). Same never-throws contract as lookupFlightPlanClient() above.
 * `unavailable` (any failure: no answer at crc-sync, non-2xx, malformed body, network, timeout) keeps "no answer" apart
 * from an empty queue; `old` and `asOf` mark an answer crc-sync kept while the SOT was unreachable.
 * @param {{fetchImpl?:typeof fetch, timeoutMs?:number, authHeaders?:()=>object}} [opts] — injectable for tests
 * @returns {Promise<{plans: Array<{id, callsign, submittedByName, submittedAt, seed}>, old: boolean, asOf: string|null,
 *   unavailable: boolean}>} never throws
 */
export async function listFiledFlightPlansClient(opts = {}) {
  const fetchImpl = opts.fetchImpl || fetch;
  const timeoutMs = opts.timeoutMs ?? FLIGHT_PLAN_LIST_CLIENT_TIMEOUT_MS;
  const authHeaders = opts.authHeaders || _syncAuthHeaders;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetchImpl('/api/flight-plan-list', { headers: authHeaders(), signal: controller.signal });
    if (!res.ok) return { ...LIST_UNAVAILABLE };
    const data = await res.json();
    if (!data || data.ok !== true || !Array.isArray(data.plans)) return { ...LIST_UNAVAILABLE };
    const old = data.old === true;
    return { plans: data.plans, old, asOf: old ? (data.asOf ?? null) : null, unavailable: false };
  } catch (err) {
    console.warn('[efsp] flight-plan list unavailable:', err.message);
    return { ...LIST_UNAVAILABLE };
  } finally {
    clearTimeout(timer);
  }
}
