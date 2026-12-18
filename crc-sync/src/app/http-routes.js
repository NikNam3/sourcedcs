'use strict';

// The HTTP surface of crc-sync, mounted by createApp (app.js). Two groups:
//   mountAuthRoutes  the Casdoor code exchange (cross-origin from crc-desktop's renderer), the WebSocket connect ticket,
//                    GET /js/config.js, GET /api/client-config and GET /api/refdata/v1/aircraft-types.json
//   mountApiRoutes   the on-demand RPC proxy endpoints crc-desktop's local server calls (ATIS, SRS clients, flight plans, stereo
//                    routes, magnetic conversion, airport weather, the terrain grid; the EFSP metrics and traffic count are gone
//                    until stage 4, 1A)
// Each takes what it reads as a plain dependency; nothing here builds a store.

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const rateLimit = require('express-rate-limit');

const auth = require('../auth');
const { createAtisTransmitHandler } = require('../atis-transmit');
const { dirs } = require('../state-paths');
const { haversineM } = require('../geo');
const { toLookupSeed } = require('../efsp/flight-plan-lookup');
const authLog = require('../log').logger('auth');
const fplLog = require('../log').logger('efsp:flight-plan-lookup');
const stereoLog = require('../log').logger('efsp:stereo-routes');

// ── CORS, scoped — only /api/auth/token is ever called cross-origin, from
// crc-desktop's Electron renderer at http://localhost:<wsPort>. Everything
// else on this API is called server-to-server (crc-desktop's local server
// proxies it) or called by the service-token holders (sourcedcs-web). ────────
const LOCALHOST_ORIGIN_RE = /^http:\/\/localhost:\d+$/;
function corsForLocalhost(req, res, next) {
  const origin = req.headers.origin;
  if (origin && LOCALHOST_ORIGIN_RE.test(origin)) {
    res.set('Access-Control-Allow-Origin', origin);
    res.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    res.set('Access-Control-Allow-Headers', 'Content-Type');
  }
  if (req.method === 'OPTIONS') return res.status(204).end();
  next();
}

// ── Auth: code exchange (browser-facing, cross-origin from crc-desktop) ────
const MAX_AUTH_CODE_LEN    = 512;
const MAX_REDIRECT_URI_LEN = 512;

function nearestAirport(lat, lon, missionData) {
  if (!missionData || !missionData.airports) return null;
  let best = null, bestDist = Infinity;
  for (const ap of missionData.airports) {
    if (ap.lat == null || ap.lon == null) continue;
    const d = haversineM(lat, lon, ap.lat, ap.lon);
    if (d < bestDist) { bestDist = d; best = ap; }
  }
  return best;
}

/** One shipped config file, parsed; a missing or broken file is an error naming it. */
function readConfigJson(name, env) {
  const file = path.join(dirs(env).configDir, name);
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`[config] cannot read ${file}: ${e.message}`);
  }
}

/**
 * @param {import('express').Express} app
 * @param {{env: object}} deps `CRCSYNC_MAPTILER_CLIENT_KEY` and `CRCSYNC_MAPTILER_KEY` are read here, and the config
 *   directory (`CRCSYNC_CONFIG_DIR`, src/state-paths.js) for the aircraft types
 */
function mountAuthRoutes(app, { env }) {
  const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { error: 'Too many auth requests — please wait before trying again.' },
  });

  // ── Dynamic client config ───────────────────────────────────────────────────
  app.get('/js/config.js', (_req, res) => {
    res.set('Content-Type', 'application/javascript; charset=utf-8');
    res.set('Cache-Control', 'no-store');
    res.send(
      'var CASDOOR_CLIENT_ID = ' + JSON.stringify(auth.CASDOOR_CLIENT_ID) + ';\n' +
      'var CASDOOR_ENDPOINT  = ' + JSON.stringify(auth.CASDOOR_ENDPOINT)  + ';\n'
    );
  });

  // Browsers send an OPTIONS preflight before the actual POST (since the real
  // request carries a Content-Type header) — app.post() alone never sees that
  // preflight, so it needs its own route or the preflight gets no CORS headers
  // and the browser blocks the real request before it's ever sent.
  app.options('/api/auth/token', corsForLocalhost);
  app.post('/api/auth/token', corsForLocalhost, authLimiter, async (req, res) => {
    const { code, redirectUri } = req.body || {};
    if (!code || typeof code !== 'string' || code.length > MAX_AUTH_CODE_LEN) {
      return res.status(400).json({ error: 'Missing or invalid code' });
    }
    if (!redirectUri || typeof redirectUri !== 'string' || redirectUri.length > MAX_REDIRECT_URI_LEN) {
      return res.status(400).json({ error: 'Missing or invalid redirectUri' });
    }
    try {
      const tokenData = await auth.casdoorTokenExchange(code, redirectUri);
      if (tokenData.error) {
        authLog.warn('Casdoor token exchange error', { error: tokenData.error, description: tokenData.error_description });
        return res.status(400).json({ error: tokenData.error_description || tokenData.error });
      }
      if (!tokenData.access_token) {
        return res.status(400).json({ error: 'No access token returned by Casdoor' });
      }
      res.json({ access_token: tokenData.access_token });
    } catch (err) {
      authLog.error('token exchange failed', { error: err.message });
      res.status(502).json({ error: 'Casdoor exchange failed' });
    }
  });

  // ── Auth: WS connect ticket (server-to-server, proxied by crc-desktop) ─────
  // Single-use / 30s TTL — see src/auth.js for why this exists instead of the
  // bearer JWT riding directly in the /feed WebSocket URL.
  app.post('/api/ws-ticket', auth.requireAuth, (req, res) => {
    res.json({ ticket: auth.mintTicket(req.user), expiresInMs: 30000 });
  });

  // ── Client config: the MapTiler key crc-desktop draws its basemap with ────
  // The client holds no key (MAPKEY, H82 R3-39): it asks here after login, so
  // rotating the key is an env change on this server, not a client release.
  // CRCSYNC_MAPTILER_CLIENT_KEY (a browser-restricted key) wins; CRCSYNC_MAPTILER_KEY is the fallback, so one key
  // works (H156 MT-K1). Neither is a terrain key any more (docs/adr/0133).
  const maptilerClientKey = (env.CRCSYNC_MAPTILER_CLIENT_KEY || '').trim() || (env.CRCSYNC_MAPTILER_KEY || '').trim() || null;
  app.get('/api/client-config', auth.requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json({ maptilerKey: maptilerClientKey });
  });

  // ── Aircraft types: the display labels crc-desktop's track labels use, crc-sync's shipped config (DES-SSOT-P05 §5.4) ──
  // The path keeps its old name, which crc-desktop asks. Read once here, so a missing or broken file is a start-up error
  // naming it; the ETag is the content's hash, so a client that has it gets a 304.
  const aircraftTypes = Buffer.from(JSON.stringify(readConfigJson('aircraft-types.json', env)));
  const aircraftTypesEtag = `"${crypto.createHash('sha256').update(aircraftTypes).digest('hex').slice(0, 32)}"`;
  app.get('/api/refdata/v1/aircraft-types.json', auth.requireAuth, (req, res) => {
    res.set({ ETag: aircraftTypesEtag, 'Cache-Control': 'no-cache', 'Content-Type': 'application/json; charset=utf-8' });
    if (req.headers['if-none-match'] === aircraftTypesEtag) return res.status(304).end();
    res.end(aircraftTypes);
  });
}

// An old answer's marks, for a flight-plan route's body.
const ageOf = (result) => (result.old ? { old: true, asOf: result.asOf } : {});

/**
 * @param {import('express').Express} app
 * @param {object} deps
 * @param {{lookup: Function, list: Function}} deps.flightPlans the DD1801 reader (app/sot-collections.js)
 * @param {{now: () => number}} deps.missionClock the mission clock; the lookup seed's departure HHMM is on it
 * @param {{now: () => number}} deps.wallClock the wall clock (the plan's time is real-world)
 * @param {object} deps.atisStore
 * @param {object} deps.atisFrequencies atis-frequencies.js: the frequencies the ATIS loop transmits on
 * @param {object} deps.grpcClient
 * @param {object} deps.wsHub `setAtisActive`, `getMissionData`
 * @param {object} deps.stereoRoutes
 * @param {object} deps.theaterContext
 * @param {{get:(airportName:string)=>object|undefined}} deps.airportWeather
 * @param {object} [deps.serverResources] server-resources.js (docs/adr/0141): GET /api/server/resources
 * @param {(end: string) => number|null} [deps.runwayHeadingTrue] a facility file's runway end (`LTAG/05`) by its true
 *   heading, null when no file has that end (facility/directory.js endGeometry)
 */
function mountApiRoutes(app, { flightPlans, missionClock, wallClock, atisStore, atisFrequencies, grpcClient, wsHub, stereoRoutes, theaterContext, airportWeather, terrainStore, serverResources = null, runwayHeadingTrue = () => null }) {
  // ── On-demand RPC proxy endpoints (per-action, not shared streams) ─────────
  // ATIS on the airport's one or two frequency records (docs/adr/0158 §5, docs/wip/DES-SSOT-P05-FREQ.md §5.4); ownership per
  // frequency, see src/atis-store.js and src/atis-transmit.js.
  app.post('/api/atis-transmit', auth.requireAuth, createAtisTransmitHandler({ atisStore, grpcClient, wsHub, atisFrequencies }));

  app.get('/api/srs-clients', auth.requireAuth, (_req, res) => {
    grpcClient.getSrsClients()
      .then(data => res.json(data))
      .catch(err => res.status(503).json({ error: err.message }));
  });

  // EFSP CreateStrip pre-fill: the DD1801 plans the SOT holds, read from the collection follower's
  // kept answer (efsp/flight-plan-lookup.js, app/sot-collections.js), so nothing here waits on the network. The seed's
  // departure HHMM is the plan's real-world time on the mission clock (toLookupSeed, DES-V26 §3.2). An old answer
  // (the SOT unreachable) is still served, marked `old` with its `asOf`. Still wrapped, so a bug there answers 503
  // instead of throwing out of the handler.
  app.get('/api/flight-plan-lookup/:callsign', auth.requireAuth, (req, res) => {
    try {
      const result = flightPlans.lookup(req.params.callsign);
      if (!result.found) return res.status(404).json({ found: false, reason: result.reason });
      res.json({ found: true, seed: toLookupSeed(result.plan, wallClock.now(), missionClock.now()), ...ageOf(result) });
    } catch (err) {
      fplLog.error('unexpected error, responding 503 instead of crashing', { err });
      res.status(503).json({ found: false, reason: 'lookup failed unexpectedly' });
    }
  });

  // §9.10's canned-route table (docs/adr/0050), for EFSP's file-by-short-name
  // picker. Active routes only: a retired route must not be offered, and the
  // client has no business rendering one it would then be refused for filing.
  // Read-only — there is no editor this slice, and an editor cannot just POST
  // here, because guide §8.4 requires configuration changes to be versioned
  // and attributed. Same never-throws-out-of-the-handler discipline as the
  // flight-plan route above; the table is already in memory.
  app.get('/api/stereo-routes', auth.requireAuth, (_req, res) => {
    try {
      res.json({ ok: true, routes: stereoRoutes.getActiveStereoRoutes() });
    } catch (err) {
      stereoLog.error('unexpected error, responding 503 instead of crashing', { err });
      res.status(503).json({ ok: false, reason: 'stereo route lookup failed unexpectedly' });
    }
  });

  // A typed magnetic heading, course or radial → true, at a position, on the
  // mission date (docs/adr/0085). The client never converts a typed magnetic
  // value itself (decisions S-R2-12); it asks here, so what is typed and what
  // is shown go through the same model. A runway named by its number (`runwayEnd=LTAG/05`) that a facility file has answers
  // the end's surveyed true heading instead: its number is only a rounded magnetic name (Incirlik's 05 is 052.7 true).
  app.get('/api/magnetic/to-true', auth.requireAuth, (req, res) => {
    const magDeg = Number(req.query.magDeg), lat = Number(req.query.lat), lon = Number(req.query.lon);
    if (![magDeg, lat, lon].every(Number.isFinite)) return res.status(400).json({ error: 'magDeg, lat and lon must be numbers' });
    const variationDeg = theaterContext.variationAt(lat, lon);
    const surveyed = typeof req.query.runwayEnd === 'string' ? runwayHeadingTrue(req.query.runwayEnd) : null;
    if (Number.isFinite(surveyed)) return res.json({ trueDeg: surveyed, variationDeg, runwayEnd: req.query.runwayEnd });
    const trueDeg = theaterContext.magneticToTrue(magDeg, lat, lon);
    if (trueDeg == null) return res.status(503).json({ error: 'magnetic variation unknown here' });
    res.json({ trueDeg, variationDeg });
  });

  app.get('/api/apt-weather', auth.requireAuth, (req, res) => {
    const missionData = wsHub.getMissionData();
    const { lat, lon, name } = req.query;
    let airport = null;
    if (name) {
      airport = (missionData?.airports || []).find(a => a.name === name);
    } else if (lat != null && lon != null) {
      airport = nearestAirport(parseFloat(lat), parseFloat(lon), missionData);
    }
    if (!airport) return res.status(404).json({ error: 'airport not found' });
    const w = airportWeather.get(airport.name);
    if (!w) return res.status(503).json({ error: 'weather not yet available for this airport' });
    // The wind leaves here in both frames, named (decisions.md H76): tower and
    // ATIS readouts use windFromMagnetic, METAR-style text windFromTrue. The raw
    // `windFrom` is not sent, so no client can show it without saying which.
    const { windFrom, ...rest } = w;
    res.json({ airport: airport.name, ...rest, ...theaterContext.windFrom(windFrom, airport.lat, airport.lon) });
  });

  // docs/adr/0141: the process's own CPU, memory, event-loop delay and ticker cost, the rolling window.
  if (serverResources) app.get('/api/server/resources', auth.requireAuth, (req, res) => res.json(serverResources.snapshot()));

  if (terrainStore) mountTerrainRoutes(app, terrainStore);
}

/**
 * The loaded theater's terrain cache (docs/adr/0133), for crc-desktop's contours and radar-debug LOS: the file as the
 * build wrote it (src/terrain-grid.js), gzipped once per file when the caller accepts it, with an ETag so a client that
 * has it gets a 304. 404 when no cache is loaded for the theater. Never reaches DCS or any web service.
 */
function mountTerrainRoutes(app, terrainStore) {
  let gz = { of: null, bytes: null };
  app.get('/api/terrain/status', auth.requireAuth, (_req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(terrainStore.status());
  });
  app.get('/api/terrain/grid', auth.requireAuth, (req, res) => {
    const file = terrainStore.fileBytes;
    if (!file) return res.status(404).json({ error: 'no terrain cache for this theater', ...terrainStore.status() });
    const { theater, spacingM, builtAt } = terrainStore.grid.header;
    const etag = `"${theater}-${spacingM}-${builtAt}"`;
    res.set({ ETag: etag, 'Cache-Control': 'no-cache', 'Content-Type': 'application/octet-stream', Vary: 'Accept-Encoding' });
    if (req.headers['if-none-match'] === etag) return res.status(304).end();
    if (/\bgzip\b/.test(req.headers['accept-encoding'] || '')) {
      if (gz.of !== file) gz = { of: file, bytes: zlib.gzipSync(file) };
      res.set('Content-Encoding', 'gzip');
      return res.end(gz.bytes);
    }
    res.end(file);
  });
}

module.exports = { mountAuthRoutes, mountApiRoutes };
