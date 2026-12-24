'use strict';

// The theater's drawn charts (crc-sync docs/adr/0202): the published airspace no Position owns, the airways and the minimum altitudes. Fetched from GET
// /api/charts when a `theater` message arrives and kept in memory; a failure is tried again by itself. A leaf: the caller gives the auth
// headers. A new chart reaches a client at its next connection.

const RETRY_MS = 30_000;

let charts = [];
let etag = null;
let loadedFor = null;
let timer = null;
const listeners = [];

/** The shapes of each chart of one kind, chart by chart. */
export const chartsOf = (kind) => charts.filter(c => c.kind === kind).map(c => c.geojson.features);
/** Every shape of the charts of one kind. */
export const chartFeatures = (kind) => chartsOf(kind).flat();
/** Runs `fn` each time the charts changed. */
export function onCharts(fn) { listeners.push(fn); }

function keep(next) { charts = next; listeners.forEach(fn => fn()); }

/** @param {string|null} theater @param {() => object} headers the auth headers, read again at each try */
export async function loadCharts(theater, headers, { fetchFn = fetch, wait = setTimeout, stopWait = clearTimeout } = {}) {
  stopWait(timer); timer = null;
  if (loadedFor !== theater) { loadedFor = theater; etag = null; if (charts.length) keep([]); }
  if (!theater) return;
  try {
    const res = await fetchFn('/api/charts', { headers: { ...headers(), ...(etag && { 'If-None-Match': etag }) } });
    if (res.status === 304) return;
    if (!res.ok) throw new Error('HTTP ' + res.status);
    const body = await res.json();
    if (loadedFor !== theater) return; // another map meanwhile, with a load of its own
    if (body.theater !== theater) throw new Error(`the charts are for ${body.theater}`);
    etag = res.headers.get('etag');
    keep(body.charts);
  } catch (e) {
    if (loadedFor !== theater) return;
    console.warn(`[charts] ${e.message}; next try in ${RETRY_MS / 1000} s`);
    timer = wait(() => loadCharts(theater, headers, { fetchFn, wait, stopWait }), RETRY_MS);
  }
}
