'use strict';

const { WebSocketServer, WebSocket } = require('ws');
const { presentTrack, presentable, labelPart } = require('./surveillance/presentation');
const { createSurveillance } = require('./surveillance');
const { createAptConfig } = require('./apt-config');
const { createAtisFrequencies } = require('./atis-frequencies');
const { consumeTicket } = require('./auth');
const { WALL_CLOCK } = require('./mission-clock');
const { WIRE_PROTOCOL } = require('./wire-protocol');
const { isRadioOnlyRequest, mayReceive } = require('./radio/radio-session');
const { conflictSuppressAck } = require('./efsp/wire/frames');
const { ROLES } = require('./efsp/authority/roles');
const log = require('./log').logger('ws-hub');

// The ENVELOPE version on every frame. It is not the wire protocol (src/wire-protocol.js, docs/adr/0103) and must stay 1:
// the soak matches the literal prefix '{"version":1,"type":...' to inject faults.
const VERSION  = 1;
const UPDATE_REQUIRED_CLOSE = 4426;
const TICK_MS  = 500; // delta broadcast rate, one timer for every session

const MAX_NAME_LEN = 40;

/** A missing or non-integer `protocol` is protocol 1: clients from before the handshake send none. */
function parseProtocol(raw) {
  return /^[1-9][0-9]{0,8}$/.test(raw || '') ? Number(raw) : 1;
}

const NO_PICTURE = {
  coverageFor: () => ({ radars: [], radarIds: new Set(), signedOnPositions: [], radarBearingPositions: [], datalink: false }),
  illuminated: () => new Map(),
  radars: () => [],
};

/**
 * Does this session hold a Position of a tactical Facility (docs/adr/0156: a carrier flight's name reaches the tactical
 * controllers only)? A tactical Facility is one with a TAC_C2 Position (DES-ROLES §4.3: a property, any number of them).
 */
function _holdsTactical(session, facilityConfig) {
  const held = session && session.coverage && session.coverage.signedOnPositions;
  if (!Array.isArray(held) || !facilityConfig || typeof facilityConfig.hasRole !== 'function') return false;
  return held.some(p => p && p.facilityId && facilityConfig.hasRole(p.facilityId, ROLES.TAC_C2));
}

class WsHub {
  /**
   * @param {object} deps
   * @param {object} deps.trackStore
   * @param {object} deps.collabStore
   * @param {object} [deps.efsp]         EFSP facade, src/efsp/index.js
   * @param {object} [deps.picture]      the radar picture (docs/adr/0042):
   *   { coverageFor(controllerId), illuminated(), radars() }. Without one,
   *   nobody sees anything — there is no "send everything" mode any more.
   * @param {object} [deps.surveillance] src/surveillance/index.js — who each
   *   contact is and what its transponder sends (docs/adr/0059).
   * @param {object} [deps.clock]        the mission clock (docs/adr/0079) —
   *   what the topbar's Zulu clock shows, and the client's only source of it.
   * @param {object} [deps.theater]      src/theater-context.js (docs/adr/0085) —
   *   the `theater` message: transition altitude and magnetic variation.
   * @param {number} [deps.wireProtocol] the protocol this server speaks (docs/adr/0103); tests only, defaults to WIRE_PROTOCOL.
   * @param {object} [deps.wallClock]    real time, for the sign-on grace only (docs/adr/0096).
   * @param {number} [deps.signOnGraceMs] how long a closed session keeps its sign-ons (config/sign-on-grace.json); 0 signs off at once.
   * @param {string} [deps.downloadUrl]  where `update-required` points an out-of-date client (CRCSYNC_DOWNLOAD_URL); omitted when unset.
   * @param {Map} [deps.pendingSignOffs] controllerId -> { session, dueAt }: the sessions closed but still within the sign-on grace. The
   *   composition root creates the Map and hands it to createEfsp's `isAbsent` as well, so the PositionStores see it; omitted, the hub owns one.
   * @param {() => void} [deps.onEfspChange] after any delivery of EFSP frames (`_deliver`), so the obligation re-check follows a controller's
   *   op, a monitor's delta, the carrier tick and the archiver alike and a re-cleared Strip's badge clears with the Mutation that cleared it
   *   (docs/adr/0067). It closes the hub <-> alert-monitor cycle, which is why it is a dependency and not something the hub builds.
   * @param {(name:string, fn:Function, periodMs:number) => *} [deps.timeTick] times the 500 ms feed tick as `hub-feed` (server-resources.js, docs/adr/0141).
   * @param {{setSuppressed: Function}} [deps.conflictAlert] the CA/MCI monitor (conflict-alert.js), for a controller's suppress
   *   (docs/adr/0145). Absent: every suppress is refused.
   * @param {object} [deps.atisFrequencies] atis-frequencies.js: the airports' ATIS frequency records the apt-config message
   *   carries, and aptAtisFrequencySet's change (docs/wip/DES-SSOT-P05-FREQ.md §5.4). Absent: none, and every set is SOT_UNAVAILABLE.
   */
  constructor({ trackStore, collabStore, efsp = null, picture = null, surveillance = null, clock = WALL_CLOCK, theater = null, wireProtocol = WIRE_PROTOCOL, downloadUrl = null, wallClock = WALL_CLOCK, signOnGraceMs = 0, aptConfig = createAptConfig(), pendingSignOffs = new Map(), onEfspChange = null, timeTick = (name, fn) => fn(), conflictAlert = null, radioRelay = null, atisFrequencies = createAtisFrequencies({ serviceFrequencies: null }) }) {
    this._conflictAlert = conflictAlert;
    this._radioRelay = radioRelay; // docs/adr/0160: the relay's link groups family (radio/relay-wire.js)
    this._aptConfig = aptConfig; // per-airport ATIS config, built by the composition root
    this._atisFrequencies = atisFrequencies; // the ATIS frequency records (SOT), joined into the apt-config message
    this._wall = wallClock;
    this._signOnGraceMs = signOnGraceMs;
    this._pendingSignOff = pendingSignOffs; // controllerId -> { session, dueAt } (wall time): a closed session still holding its Positions
    this._wireProtocol = wireProtocol;
    this._downloadUrl  = downloadUrl;
    this._refusedSeen  = new Set(); // who|clientVersion already logged at info
    this._trackStore  = trackStore;
    this._collabStore = collabStore;
    this._efsp        = efsp;
    this._picture     = picture || NO_PICTURE;
    this._surv        = surveillance || createSurveillance({ collab: collabStore });
    this._wss         = null;
    this._timer       = null;
    this._sessions    = new Map(); // ws -> session
    this._missionData = null;
    this._missionId   = null;
    this._weather     = null;
    this._clock       = clock;
    this._theater     = theater;
    this._grpcStatus  = 'disconnected';
    this._srsStatus   = 'disconnected';
    this._atisActive  = []; // [{ frequency, ownerId }] — see setAtisActive()
    // trackId -> { fp, rev }: bumped when anything about who the contact is
    // changes (its flight, tag or IFF declaration), so every session relabels
    // it on the next tick without waiting for a sweep. See _refreshLabels().
    this._labels = new Map();
    // trackId -> describe() output, rebuilt each tick.
    this._described = new Map();
    // The whole EFSP alert state (docs/adr/0058, 0067), empty until a
    // monitor reports — so a client connecting to a freshly started server
    // is told "nothing is wrong" rather than keeping what it had.
    this._efspAlerts = { conformance: [], conflictAlert: [], obligations: [], surveillance: [], tofiRegime: [] };
    this._onEfspChange = onEfspChange;
    this._timeTick = timeTick;
    this._inEfspChange = false;
  }

  attach(httpServer) {
    this._wss = new WebSocketServer({
      server: httpServer,
      path: '/feed',
      verifyClient: (info, cb) => {
        const url    = new URL(info.req.url, 'http://x');
        const ticket = url.searchParams.get('ticket');
        const user   = ticket ? consumeTicket(ticket) : null;
        if (!user) return cb(false, 401, 'invalid or expired ticket');
        info.req.crcUser = user;
        cb(true);
      },
    });
    this._wss.on('connection', (ws, req) => { if (this._admit(ws, req)) this._onConnect(ws, req); });
    this._timer = setInterval(() => this._timeTick('hub-feed', () => this._tickAll(), TICK_MS), TICK_MS);
    log.info('/feed attached');
  }

  /** How many /feed sessions are open (docs/adr/0141). */
  sessionCount() { return this._sessions.size; }

  /** Tests only (the Playwright hook, src/test-reset.js): make this hub speak another protocol until the process ends. */
  setWireProtocolForTest(n) { this._wireProtocol = n; }

  _updateRequiredMsg(clientProtocol) {
    const frame = { version: VERSION, type: 'update-required', serverProtocol: this._wireProtocol, clientProtocol };
    if (this._downloadUrl) frame.downloadUrl = this._downloadUrl;
    return frame;
  }

  /**
   * The wire protocol handshake (docs/adr/0103). Exact match, or the client gets one `update-required` frame and close
   * 4426: no session, no coverage, no snapshot. Runs in the connection listener, not in `_onConnect`, which tests and the
   * soak call directly.
   * @returns {boolean} whether the client was admitted
   */
  _admit(ws, req) {
    const url = new URL(req.url || '/', 'http://x');
    const clientProtocol = parseProtocol(url.searchParams.get('protocol'));
    if (clientProtocol === this._wireProtocol) return true;
    const clientVersion = (url.searchParams.get('client') || 'unknown').slice(0, 40);
    const u = req.crcUser || {};
    const who = u.name || u.preferred_username || u.sub || 'unknown';
    const key = `${who}|${clientVersion}`;
    const first = !this._refusedSeen.has(key);
    this._refusedSeen.add(key);
    log[first ? 'info' : 'debug']('client refused: update required', { who, clientVersion, clientProtocol, serverProtocol: this._wireProtocol });
    try { ws.send(JSON.stringify(this._updateRequiredMsg(clientProtocol))); } catch (_) { /* closing anyway */ }
    ws.close(UPDATE_REQUIRED_CLOSE, 'update required');
    return false;
  }

  /** Stops the tick `attach()` started, so a process (or a test) holding a hub can end. Idempotent. */
  stop() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  }

  getMissionData() { return this._missionData; }

  setMissionData(data) {
    this._missionData = data;
    this._missionId    = Date.now().toString(36) + Math.random().toString(36).slice(2);
    this._broadcast(this._initMsg());
    // A new theater means a new set of airfields, so every airfield-selector
    // resolves to something different. Nobody's coverage survives a mission
    // change untouched.
    this.refreshAllCoverage();
  }

  setWeather(data)    { this._weather = data; this._broadcast(this._weatherMsg()); }
  /** Re-anchors every client's Zulu clock — after each mission-clock sample, and on a slow timer so a WALL-sourced clock still reaches them. */
  broadcastGameTime() { this._broadcast(this._gameTimeMsg()); }
  /** The theater, or the date its magnetic variation is computed for, changed (docs/adr/0085). */
  broadcastTheater()  { if (this._theater) this._broadcast(this._theaterMsg()); }

  /**
   * The radar list changed under everyone — a mission loaded, or an AWACS took
   * off or landed. Every session's coverage is re-resolved and re-sent, since
   * a selector that matched nothing a moment ago may match now.
   *
   * Cheap enough to call freely: resolving one session's coverage is a walk
   * over the radar list, and the message only goes out when it actually
   * changed (see _refreshCoverage).
   */
  refreshAllCoverage() {
    for (const [ws, session] of this._controllerSessions()) this._refreshCoverage(ws, session);
  }
  setGrpcStatus(s)    { this._grpcStatus = s; this._broadcastStatus(); }
  setSrsStatus(s)     { this._srsStatus = s; this._broadcastStatus(); }

  /**
   * docs/adr/0058 — the WHOLE current alert state, conformance and short-term
   * conflict, each time it changes. Full state rather than a delta: it is
   * small (only flights with something wrong are in it), it clears itself by
   * simply no longer listing a flight, and a connecting client needs exactly
   * this message anyway.
   *
   * Scoped per session (docs/adr/0059). Conformance is about a flight and
   * goes to everybody, like the correlation it rides on. A short-term
   * conflict goes only to a controller at an ATC Position with track control
   * of one of the aircraft (docs/adr/0147, asked of the monitor), and only when
   * both aircraft are in their own picture.
   */
  broadcastEfspAlerts(alerts) {
    this._efspAlerts = alerts;
    for (const [ws, session] of this._controllerSessions()) {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(this._efspAlertsMsg(session)));
    }
  }

  _efspAlertsMsg(session) {
    const a = this._efspAlerts || {};
    const seen = (session && session.lastSent) || new Map();
    // docs/adr/0147: one of the session's Positions works one of the aircraft; docs/adr/0118: an MCI also needs that
    // Position's Facility to let the intruder through (base altitude, inhibit).
    const positions = (session && session.coverage && session.coverage.signedOnPositions) || [];
    const forSession = typeof a.conflictAlertFor === 'function' ? (c) => a.conflictAlertFor(c, positions) : () => true;
    // docs/adr/0145: shown as suppressed where one of the session's own Positions suppressed it.
    const asForSession = typeof a.conflictAlertAs === 'function' ? (c) => a.conflictAlertAs(c, positions) : (c) => c;
    const conflictAlert = session && session.coverage && session.coverage.conflictAlert
      ? (a.conflictAlert || []).filter(c => seen.has(String(c.a)) && seen.has(String(c.b)) && forSession(c)).map(asForSession)
      : [];
    // Obligations (docs/adr/0067) and conformance are about flights, so a
    // session that reads only what it owns (docs/adr/0080) gets its own
    // flights' alerts and nobody else's.
    // docs/adr/0119: an airspace-entry alert goes only to a session holding the airspace's controlling Position or a
    // Position working the flight (asked of the monitor, never sent).
    const airspaceEntry = typeof a.airspaceEntryFor === 'function' ? (a.airspaceEntry || []).filter(x => a.airspaceEntryFor(x, positions)) : [];
    // docs/adr/0124 §1: the airspace card's flight list, for the airspaces this session's Positions may approve entry into.
    const airspaceTraffic = typeof a.airspaceTrafficFor === 'function' ? a.airspaceTrafficFor(positions) : [];
    // docs/adr/0134: the Strips this session holds whose flight is airborne inside the Strip's approved airspace.
    const airspaceInside = typeof a.airspaceInsideFor === 'function' ? a.airspaceInsideFor(positions) : [];
    // docs/adr/0136: the Strips this session holds whose flight is filed through an ACTIVE SUA with nothing coordinated.
    const airspaceCoordinate = typeof a.airspaceCoordinateFor === 'function' ? a.airspaceCoordinateFor(positions) : [];
    const msg = { version: VERSION, type: 'efsp-alerts', conformance: a.conformance || [], tofiRegime: a.tofiRegime || [], conflictAlert, airspaceEntry, airspaceTraffic, airspaceInside, airspaceCoordinate, obligations: a.obligations || [], surveillance: a.surveillance || [] };
    return this._efspFilter(session, msg) || msg;
  }

  /** What `session` is sent for an EFSP message: the same object, a filtered copy, or null (docs/adr/0080). */
  _efspFilter(session, msg) {
    return session && this._efsp && typeof this._efsp.filterForSession === 'function'
      ? this._efsp.filterForSession(session, msg)
      : msg;
  }

  /**
   * Every EFSP broadcast goes through here rather than `_broadcast`, so a
   * session that reads only what it owns is sent its own flights only. A
   * session that reads everything is sent the very same object, and the JSON is
   * built once per distinct message however many sessions share it.
   */
  _broadcastEfsp(msg) {
    if (!this._wss) return;
    const encoded = new Map(); // message object -> its JSON
    for (const client of this._wss.clients) {
      if (client.readyState !== WebSocket.OPEN || !mayReceive(this._sessions.get(client), msg)) continue;
      const out = this._efspFilter(this._sessions.get(client), msg);
      if (!out) continue;
      let payload = encoded.get(out);
      if (payload === undefined) { payload = JSON.stringify(out); encoded.set(out, payload); }
      client.send(payload);
      // A filtered board delta may carry a Strip that has only now become this
      // session's: its correlation and MARSA records come with it.
      if (out !== msg && msg.type === 'efsp-board-delta' && this._efsp && typeof this._efsp.supplementFor === 'function') {
        for (const extra of this._efsp.supplementFor(this._sessions.get(client), out)) client.send(JSON.stringify(extra));
      }
    }
  }

  /**
   * THE way an EFSP frame leaves the hub (ARCH-S #3). Every producer hands over FINISHED frames, built in wire/frames.js
   * or by its family; the hub builds none. Each frame goes through the read scope (`_broadcastEfsp`, docs/adr/0080), and
   * when anything was sent the post-change hook runs, so the obligation re-check follows a controller's op, a monitor's
   * delta, the carrier tick, the archiver and the HTTP airspace path alike. A round trip's `directed` frames go between
   * the broadcasts and the hook.
   * @param {{broadcasts?: object[], directed?: object[]}} out
   */
  _deliver({ broadcasts, directed } = {}) {
    const frames = broadcasts || [];
    for (const frame of frames) this._broadcastEfsp(frame);
    // docs/adr/0100 §6: an Undo's panel message, after its Board event, to the sessions signed on to the voided Position.
    this._sendDirected(directed);
    // After the broadcasts, so a client sees the Strip change before the alert change. Guarded: a monitor bug must
    // never cost the sender's round trip. Not re-entered: the hook may itself send frames.
    if (this._onEfspChange && frames.length > 0 && !this._inEfspChange) {
      this._inEfspChange = true;
      try { this._onEfspChange(); } catch (err) { log.error('onEfspChange failed', { err }); } finally { this._inEfspChange = false; }
    }
  }

  /**
   * A round trip that settles later (wire/skeleton.js's applyAsync, a change the SOT decides): its ack goes to the
   * sender if the socket is still open, else it is dropped (a replay gets it from the cache); its broadcasts are
   * delivered either way, through `_deliver` like any round trip's.
   */
  _settleEfsp(ws, later) {
    later.then((out) => {
      if (!out) return;
      if (out.ack && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(out.ack));
      this._deliver(out);
    }).catch((err) => { log.error('EFSP round trip failed', { err }); });
  }

  /** Server-originated EFSP frames (a monitor, the carrier tick, the archiver, the HTTP airspace path): one frame or a list. */
  deliverEfsp(frames) { this._deliver({ broadcasts: [].concat(frames || []).filter(Boolean) }); }

  /**
   * The PAR sample (docs/adr/0112): one frame per session per PAR tick, carrying only the samples of the finals worked by a
   * Position this session is signed on to (Primary or Observer), never anyone else's, and the approach each of those finals'
   * next aircraft flies (`approaches`, ParMonitor#finalApproaches), so the PAR controller can set its values with nobody on
   * the final (decisions H156 PV-Q1 a, H161 V2-Q1 a). A session that had either and now has neither is sent one empty frame,
   * so its panel clears; a session that never had any is sent nothing. Not an EFSP frame: it is a sensor's output, like the
   * track `delta`, with no sequence, no resync and nothing to audit, so it does not go through `deliverEfsp` (whose
   * post-change hook would re-run the obligation check twice a second for nothing).
   * @param {object[]} samples ParMonitor#tick()'s entries
   * @param {object[]} [approaches] ParMonitor#finalApproaches()'s entries
   */
  sendParSamples(samples, approaches = []) {
    if (!this._efsp) return;
    const list = samples || [];
    const finals = approaches || [];
    const facilities = [...new Set([...list, ...finals].map(s => s.facilityId))];
    for (const [ws, session] of this._controllerSessions()) {
      if (ws.readyState !== WebSocket.OPEN) continue;
      const held = new Set();
      for (const facilityId of facilities) {
        const store = this._efsp.positionStoreFor(facilityId);
        for (const positionId of store ? store.signedOnBy(session.controllerId) : []) held.add(`${facilityId}:${positionId}`);
      }
      const isMine = (s) => held.has(`${s.facilityId}:${s.positionId}`);
      const mine = list.filter(isMine);
      const mineFinals = finals.filter(isMine);
      const any = mine.length > 0 || mineFinals.length > 0;
      if (!any && !session.parSampled) continue;
      session.parSampled = any;
      ws.send(JSON.stringify(this._parSampleMsg(mine, mineFinals)));
    }
  }

  _parSampleMsg(samples, approaches = []) { return { version: VERSION, type: 'par-sample', at: this._clock.now(), samples, approaches }; }

  /** The booking calendar (docs/adr/0098 §9): information, the same for everyone; the last one is also sent on connect. */
  broadcastAirspaceCalendar(msg) { this._calendarMsg = msg; this._broadcast(msg); }

  // Live "who's transmitting ATIS on which frequency" list, from
  // AtisStore.getActive() — called by server.js after every
  // /api/atis-transmit mutation and on a periodic tick, so every connected
  // client sees it (not just the next one to collide with it via a 409).
  setAtisActive(list) { this._atisActive = list; this._broadcast(this._atisMsg()); }

  // Message shapes below keep the type names, field names and the connect-time
  // send order of _onConnect, so the renderer's message switch in app.js reads
  // one protocol over the ticket-based /feed WebSocket.

  _statusMsg()  { return { version: VERSION, type: 'status', grpc: this._grpcStatus, srs: this._srsStatus }; }
  _weatherMsg() { return { version: VERSION, type: 'weather', pressurePa: this._weather.pressurePa, tempK: this._weather.tempK }; }
  // Already Zulu (the SOT's sim.time, mission-clock.js): the client only
  // advances it between messages. `reason` says why a WALL clock is WALL
  // (an UPPER_SNAKE code); null otherwise, and for a clock that has none.
  _gameTimeMsg(){
    const source = this._clock.source;
    const reason = source === 'WALL' ? (this._clock.reason ?? null) : null;
    return { version: VERSION, type: 'game-time', zuluMs: this._clock.now(), source, reason };
  }
  _atisMsg()      { return { version: VERSION, type: 'atis', active: this._atisActive }; }
  // What the map is (docs/adr/0085): transition altitude, and the magnetic
  // variation grid every true bearing is shown through. Its own message, not a
  // field of `game-time`: it is a few hundred numbers that change once per
  // mission load or mission day, and `game-time` goes out every 5 s.
  _theaterMsg() { return { version: VERSION, type: 'theater', ...this._theater.wireBody() }; }
  // The airports' runway, info letter and manual weather (apt-config.js), and their ATIS frequencies from the SOT's records
  // (atis-frequencies.js: `atis`, and `atisState` OK, OLD or NONE).
  _aptConfigMsg() { return { version: VERSION, type: 'apt-config', airports: this._aptConfig.getAptConfig(), ...this._atisFrequencies.view() }; }

  /** The apt-config message again, to everyone: the composition root calls it when an answer changes the ATIS records. */
  broadcastAptConfig() { this._broadcast(this._aptConfigMsg()); }

  /** One aptAtisFrequencySet (atis-frequencies.js): the SOT's answer, acked to the sender only. The records' change re-broadcasts. */
  async _setAtisFrequency(ws, session, msg) {
    const outcome = await this._atisFrequencies.set(msg, { sub: session.controllerId, name: session.controllerId });
    if (ws.readyState !== WebSocket.OPEN) return;
    ws.send(JSON.stringify({ version: VERSION, type: 'apt-atis-frequency-ack', requestId: msg.requestId ?? null, ...outcome }));
  }
  _initMsg() {
    return {
      version:   VERSION,
      type:      'init',
      missionId: this._missionId,
      bullseye:  this._missionData.bullseye,
      airports:  this._missionData.airports,
      waypoints: this._missionData.waypoints,
      drawings:  this._missionData.drawings,
      theatre:   this._missionData.theatre,
    };
  }

  _broadcastStatus() { this._broadcast(this._statusMsg()); }

  // ── the picture, per session ───────────────────────────────────────────────

  /**
   * Re-describes every contact once per tick (docs/adr/0059): who it is, its
   * IFF declaration, what its transponder would answer. When who it is
   * changes — correlated to a flight, a flight's callsign edited, tagged,
   * declared — its label revision moves, and every session that can see it
   * is sent the new label on this tick without waiting for a sweep. One pass
   * here instead of a hook on each of the five places that can change it.
   *
   * The AUTOMATIC IFF colour is not in the fingerprint: it depends on each
   * session's own interrogators (docs/adr/0066), so it is worked out per
   * session in presentTrack() and reaches the client with the next fresh
   * return — which is when a real interrogation happens.
   */
  _refreshLabels() {
    this._surv.identity.indexTick();
    const described = new Map();
    for (const track of this._trackStore.getAll()) {
      const id = String(track.id);
      const d = this._surv.describe(track);
      described.set(id, d);
      const w = d.who;
      const fp = [d.iffOverride, w.flightDataId, w.correlation, w.flightDataCallsign, w.flightDataType, w.carrierFlight, w.tag].join('|');
      const prev = this._labels.get(id);
      if (!prev) this._labels.set(id, { fp, rev: 1 });
      else if (prev.fp !== fp) this._labels.set(id, { fp, rev: prev.rev + 1 });
    }
    for (const id of [...this._labels.keys()]) if (!described.has(id)) this._labels.delete(id);
    this._described = described;
  }

  /**
   * Every contact this session's sensors have: `Map<trackId, {at, radars, dl}>`.
   *
   * Only this session's own radars count, for both whether it sees the track
   * and when — another controller's radar sweeping it must neither show it
   * here nor refresh it. `radars` carries each of this session's radars that
   * saw it, with its capabilities and its own last return, which is what
   * decides whether the controller gets a code and an altitude. A datalink
   * participant is visible to a datalink session with no radar at all.
   */
  _visibleTo(session) {
    const byId = session.radarById || new Map();
    const visible = new Map();
    for (const [trackId, byRadar] of this._picture.illuminated()) {
      let hit = null;
      for (const [radarId, at] of byRadar) {
        const radar = byId.get(radarId);
        if (!radar) continue;
        if (!hit) hit = { at, radars: [], dl: null };
        hit.radars.push({ id: radarId, caps: radar.caps, presentation: radar.presentation, sweepMs: radar.sweepMs, at });
        if (at > hit.at) hit.at = at;
      }
      if (hit) visible.set(trackId, hit);
    }
    const datalink = this._surv.datalink;
    if (datalink && session.coverage && session.coverage.datalink) {
      for (const [trackId, report] of datalink.reports()) {
        const hit = visible.get(trackId);
        if (hit) {
          hit.dl = report;
          if (report.at > hit.at) hit.at = report.at;
        } else {
          visible.set(trackId, { at: report.at, radars: [], dl: report });
        }
      }
    }
    return visible;
  }

  /** One wire track, or null when this controller must not be told about it. */
  _present(trackId, hit, visible, session) {
    const track = this._trackStore.get(trackId);
    if (!track) return null;
    const d = this._described.get(String(trackId)) || this._surv.describe(track);
    let dl = hit.dl;
    // A lock line only ever points at a contact this controller already has:
    // the datalink must not leak a position their own picture does not.
    // Nor at a ground vehicle, which nobody is shown (docs/adr/0121).
    if (dl && dl.lock && (!visible.has(String(dl.lock)) || !presentable(this._trackStore.get(dl.lock)))) dl = { ...dl, lock: null };
    return presentTrack(track, {
      at: hit.at, radars: hit.radars, dl,
      who: d.who, mode4: d.mode4, iffOverride: d.iffOverride, transponder: d.transponder,
      env: this._surv.env(), missionData: this._missionData,
      atcSession: !!(session && session.coverage && session.coverage.conflictAlert),
      tacticalSession: _holdsTactical(session, this._efsp && this._efsp.facilityConfig),
    });
  }

  /** A full track snapshot, scoped to what this session can see. */
  _pictureSnapshot(session) {
    const visible = this._visibleTo(session);
    const tracks = [];
    session.lastSent = new Map();
    session.labelRevs = new Map();
    for (const [id, hit] of visible) {
      const wire = this._present(id, hit, visible, session);
      if (!wire) continue;
      tracks.push(wire);
      session.lastSent.set(id, hit.at);
      session.labelRevs.set(id, (this._labels.get(id) || {}).rev);
    }
    return { version: VERSION, type: 'snapshot', time: Date.now() / 1000, tracks };
  }

  _coverageMsg(session) {
    return {
      version: VERSION, type: 'coverage',
      radars: session.coverage.radars,
      signedOnPositions: session.coverage.signedOnPositions,
      radarBearingPositions: session.coverage.radarBearingPositions,
      datalink: !!session.coverage.datalink,
      conflictAlert: !!session.coverage.conflictAlert,
    };
  }

  /**
   * Re-resolves one session's coverage and, if it changed, tells the client and
   * re-sends the picture from scratch.
   *
   * The full re-send matters: taking a Position releases radars, and every
   * track only those radars could see has to be withdrawn. Working that out
   * as a delta would mean diffing two coverage sets against the live picture,
   * and a snapshot says the same thing without the chance of getting it wrong.
   */
  _refreshCoverage(ws, session) {
    const next = this._picture.coverageFor(session.controllerId);
    // `conflictAlert` is whether an ATC Position is held, which decides the draw scheme
    // of every contact (docs/adr/0088) — a change of it re-sends the picture too.
    const key = (c) => [...c.radars.map(r => r.id)].sort().join(',') + (c.datalink ? '+DL' : '') + (c.conflictAlert ? '+ATC' : '')
      + (_holdsTactical({ coverage: c }, this._efsp && this._efsp.facilityConfig) ? '+TAC' : '');
    const before = key(session.coverage);
    const after = key(next);
    this._setCoverage(session, next);
    // Signed-on Positions can change without the radar set changing (signing on to GC
    // adds no scope), and the client renders the signed-on list too — so the
    // message goes out either way, and only the expensive re-send is gated.
    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(this._coverageMsg(session)));
    if (before === after) return false;

    if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(this._pictureSnapshot(session)));
    return true;
  }

  _setCoverage(session, coverage) {
    session.coverage = coverage;
    session.radarIds = coverage.radarIds;
    session.radarById = new Map(coverage.radars.map(r => [r.id, r]));
  }

  // ── Per-client lifecycle ─────────────────────────────────────────────────

  /** The open sessions that are controllers: every one but a radio-only session (radio/radio-session.js). */
  _controllerSessions() { return [...this._sessions].filter(([, session]) => !session.radioOnly); }

  /**
   * A radio-only session (decisions S-RO-1 RO1): empty coverage, no picture, no Board. It leaves `_pendingSignOff` alone, so
   * a switch from CRC to the radio inside the grace still signs the controller off.
   */
  _onRadioOnlyConnect(ws, req) {
    const user = req.crcUser;
    const who = user.name || user.preferred_username || user.sub || 'unknown';
    const session = { user, who, controllerId: who, radioOnly: true, lastSent: new Map(), labelRevs: new Map() };
    this._setCoverage(session, NO_PICTURE.coverageFor());
    this._sessions.set(ws, session);
    ws.send(JSON.stringify(this._statusMsg()));
    if (this._efsp) for (const frame of this._efsp.frequencyFrames()) ws.send(JSON.stringify(frame));
    ws.on('message', (raw) => this._onMessage(ws, session, raw));
    ws.on('error', () => {});
    ws.on('close', () => {
      this._sessions.delete(ws);
      if (this._radioRelay) this.sendRadioRelay(this._radioRelay.close(session));
    });
  }

  _onConnect(ws, req) {
    if (isRadioOnlyRequest(req)) { this._onRadioOnlyConnect(ws, req); return; }
    const user = req.crcUser;
    const session = {
      user,
      who: user.name || user.preferred_username || user.sub || 'unknown',
      // EFSP's controllerId (guide §4.8.1's actingPositionId/actorId audit
      // requirement) reuses this exact fallback chain rather than a second
      // identity scheme — see src/efsp/index.js's controllerIdFor().
      controllerId: user.name || user.preferred_username || user.sub || 'unknown',
      // trackId -> the illuminatedAt / label revision we last sent, so a tick
      // knows what is new, what was relabelled, and what has dropped out.
      lastSent: new Map(),
      labelRevs: new Map(),
    };
    // The picture this session is entitled to (docs/adr/0042). Empty until
    // they hold a radar-bearing Position, which is the whole point: a
    // controller who has declared nothing sees nothing, and the client says
    // so rather than showing a blank map.
    this._setCoverage(session, this._picture.coverageFor(session.controllerId));
    this._sessions.set(ws, session);
    // Back inside the grace: the controller never signed off (the Positions it held are still its own).
    this._pendingSignOff.delete(session.controllerId);

    // Same send order as the original _onConnect: status, init (if a
    // mission is loaded), weather, game-time, then a full track snapshot.
    // `theater` (docs/adr/0085) follows game-time, before anything with a
    // bearing in it is drawn.
    // The EFSP snapshot is appended at the end of this same connect-time
    // send order, not a separate/independent path.
    ws.send(JSON.stringify(this._statusMsg()));
    if (this._missionData) ws.send(JSON.stringify(this._initMsg()));
    if (this._weather)     ws.send(JSON.stringify(this._weatherMsg()));
    ws.send(JSON.stringify(this._gameTimeMsg()));
    if (this._theater) ws.send(JSON.stringify(this._theaterMsg()));
    ws.send(JSON.stringify(this._aptConfigMsg()));
    ws.send(JSON.stringify(this._atisMsg()));
    // Before the track snapshot, so a client knows what it is about to be
    // given a picture through — and, when that list is empty, why the picture
    // is empty too.
    ws.send(JSON.stringify(this._coverageMsg(session)));
    this._refreshLabels();
    ws.send(JSON.stringify(this._pictureSnapshot(session)));
    if (this._efsp) ws.send(JSON.stringify(this._efsp.snapshotFor(session)));
    if (this._calendarMsg) ws.send(JSON.stringify(this._calendarMsg));
    // The current conformance, conflict and obligation alerts (docs/adr/0058,
    // 0067) — always, even when empty — so a client
    // that connects mid-conflict sees it without waiting for the next change.
    ws.send(JSON.stringify(this._efspAlertsMsg(session)));

    ws.on('message', (raw) => this._onMessage(ws, session, raw));
    ws.on('error', () => {});
    ws.on('close', () => {
      this._sessions.delete(ws);
      if (this._radioRelay) this.sendRadioRelay(this._radioRelay.close(session)); // its link groups go at once, no grace
      this._onClosed(session);
    });
  }

  /**
   * A session closed. Its sign-ons stay for the grace so a network blip or a deploy restart is no sign-off (no repairs,
   * no GC offers). Another live socket of the same controller keeps them too. Grace 0 signs off at once.
   */
  _onClosed(session) {
    if (!this._efsp) return;
    for (const [, other] of this._controllerSessions()) if (other.controllerId === session.controllerId) return;
    if (!(this._signOnGraceMs > 0)) { this._signOff(session); return; }
    this._pendingSignOff.set(session.controllerId, { session, dueAt: this._wall.now() + this._signOnGraceMs });
  }

  /** Signs off every closed session whose grace has run out. Run by the `signon-grace` ticker. */
  sweepPendingSignOffs() {
    const now = this._wall.now();
    for (const [id, p] of [...this._pendingSignOff]) {
      if (p.dueAt > now) continue;
      this._pendingSignOff.delete(id);
      this._signOff(p.session);
    }
  }

  /**
   * A closed session's sign-off, with the effects of an explicit one: the repaired Boards, the Positions and the GC offer
   * are sent the way _onMessage sends a round trip, and the other sessions' coverage follows.
   */
  _signOff(session) {
    if (!this._efsp) return;
    const result = this._efsp.onDisconnect(session) || {};
    this._deliver(result);
    this._refreshOthersIfStaffingChanged();
  }

  _sendDirected(directed) {
    for (const d of directed || []) {
      for (const [client, s] of this._controllerSessions()) {
        const frame = this._efsp.directedFor ? this._efsp.directedFor(s, d) : null;
        if (frame && client.readyState === WebSocket.OPEN) client.send(JSON.stringify(frame));
      }
    }
  }

  /** Another controller's sign-off or sign-on can promote this session's Observer to Primary: tell it. */
  _refreshOthersIfStaffingChanged(except = null) {
    for (const [ws, session] of this._controllerSessions()) {
      if (session === except) continue;
      const next = this._picture.coverageFor(session.controllerId);
      if (JSON.stringify(next.signedOnPositions) !== JSON.stringify(session.coverage.signedOnPositions)) this._refreshCoverage(ws, session);
    }
  }

  /** One hub tick: describe every contact once, then serve each session. */
  _tickAll() {
    if (this._surv.datalink) this._surv.datalink.tick();
    this._refreshLabels();
    const boards = this._efsp ? this._efsp.heartbeatBoardsAll() : null;
    const stores = this._efsp ? this._efsp.heartbeatStores() : null;
    for (const [ws, session] of this._controllerSessions()) this._tick(ws, session, true, boards, stores);
  }

  /**
   * One session's tick. `labelsFresh` is false when called on its own (tests),
   * so the contacts are re-described first.
   */
  _tick(ws, session, labelsFresh = false, boardsAll = null, storesAll = null) {
    if (ws.readyState !== WebSocket.OPEN) return;
    if (!labelsFresh) this._refreshLabels();

    // EFSP heartbeat (guide §5.6 rule 5) — sent EVERY tick, unconditionally,
    // unlike the track delta below which early-returns on a quiet picture. A
    // client needs a genuine periodic signal to detect staleness; "no message
    // arrived" on an idle Board would otherwise be indistinguishable from a
    // dead connection.
    if (this._efsp) {
      // Names every Board this session is sent (docs/adr/0104): seq and epoch per Facility.
      // `stores` names every other store's seq and epoch by snapshot key (docs/adr/0106). `type` stays the second key.
      const all = boardsAll || this._efsp.heartbeatBoardsAll();
      ws.send(JSON.stringify({ version: VERSION, type: 'efsp-heartbeat', boards: this._efsp.heartbeatBoardsFor(session, all), stores: storesAll || this._efsp.heartbeatStores() }));
    }

    const lastSent = session.lastSent || (session.lastSent = new Map());
    const labelRevs = session.labelRevs || (session.labelRevs = new Map());

    // Not "what changed in the store" but "what have my sensors returned
    // since I last looked": a contact whose telemetry updated ten times
    // between sweeps is sent once, when it is illuminated.
    const visible = this._visibleTo(session);
    const updated = [];
    const relabeled = [];
    const gone = [];

    for (const [trackId, hit] of visible) {
      const rev = (this._labels.get(trackId) || {}).rev;
      const fresh = lastSent.get(trackId) !== hit.at;
      // Who the contact is — its flight, its tag, its IFF declaration — is shared state,
      // not a radar return: it shows at once rather than waiting for the next
      // sweep. Only for contacts already in the picture, so it can never leak
      // a track this controller cannot see.
      const relabel = !fresh && lastSent.has(trackId) && labelRevs.get(trackId) !== rev;
      if (!fresh && !relabel) continue;
      const wire = this._present(trackId, hit, visible, session);
      if (!wire) {
        if (lastSent.has(trackId)) gone.push(trackId);
        lastSent.delete(trackId);
        labelRevs.delete(trackId);
        continue;
      }
      if (fresh) { updated.push(wire); lastSent.set(trackId, hit.at); }
      else relabeled.push(labelPart(wire));
      labelRevs.set(trackId, rev);
    }
    for (const trackId of [...lastSent.keys()]) {
      if (visible.has(trackId)) continue;
      gone.push(trackId);
      lastSent.delete(trackId);
      labelRevs.delete(trackId);
    }

    if (updated.length === 0 && relabeled.length === 0 && gone.length === 0) return;
    ws.send(JSON.stringify({
      version: VERSION, type: 'delta', time: Date.now() / 1000, updated, relabeled, gone,
    }));
  }

  // ── Client → server mutations ────────────────────────────────────────────
  // No "assignTrackNumber" message: every contact has a track number from
  // the moment it is described (surveillance/track-numbers.js).

  _onMessage(ws, session, raw) {
    let msg;
    try { msg = JSON.parse(raw); } catch { return; }
    if (!msg) return;

    // docs/adr/0160: a session's link groups. Answered to the sender, and the relay status to whoever it changed for.
    if (this._radioRelay && this._radioRelay.handles(msg.type)) {
      this.sendRadioRelay(this._radioRelay.handle(session, msg));
      return;
    }
    if (session.radioOnly) return; // the link groups are all a radio-only session may say (decisions S-RO-1 RO1)

    // EFSP messages (efsp-mutation/efsp-resync/efsp-set-positions) — ack
    // goes to the sender only, broadcast (when present) goes to everyone
    // immediately, not on the 500ms track-delta tick (see efsp-ws.js's
    // module comment / docs/adr/0004-immediate-board-broadcast.md).
    if (this._efsp) {
      // What this session may see of the flights before and after: declaring a
      // different held set can change it (docs/adr/0080).
      const scopeBefore = msg.type === 'efsp-set-positions' && this._efsp.readScopeKey ? this._efsp.readScopeKey(session) : null;
      const result = this._efsp.handleMessage(session, msg);
      if (result) {
        if (result.ack) ws.send(JSON.stringify(result.ack));
        // One round trip's frames, in the order efsp-ws.js's skeleton fixed (wire/skeleton.js SLOT_ORDER): the
        // primary delta, the PEER Facility's, the MARSA relation's, the carrier's. Each is a delta a
        // different store owns and no Board sequence can carry (docs/adr/0022 peer replica, 0051 MARSA void,
        // 0074 carrier), sent immediately on the same round trip, never left for the next op.
        // Not every handler goes through the skeleton: the metrics report/request and the resync answers
        // return `{ ack }` alone, which means nothing to broadcast.
        this._deliver(result);
        if (result.later) this._settleEfsp(ws, result.later);
        // Declaring a different signed-on set is what changes a controller's
        // coverage (docs/adr/0042) — signing on to AP gives you the RAPCON's
        // scopes, signing off takes them away again. Done here rather than
        // inside efsp-ws.js because coverage is a property of the connection,
        // not of the Board, and efsp-ws.js has no session concept beyond the
        // controllerId it is handed.
        if (msg.type === 'efsp-set-positions') {
          this._refreshCoverage(ws, session);
          this._refreshOthersIfStaffingChanged(session);
          // Giving up TAC_C2 while keeping JTAC narrows what this session may
          // see, and taking it back widens it: the Board it already holds is
          // wrong either way, so it gets a fresh snapshot of what it may see
          // now (and the alerts scoped the same way).
          if (scopeBefore !== null && this._efsp.readScopeKey(session) !== scopeBefore && ws.readyState === WebSocket.OPEN) {
            ws.send(JSON.stringify(this._efsp.snapshotFor(session)));
            ws.send(JSON.stringify(this._efspAlertsMsg(session)));
          }
        }
        return;
      }
    }

    // docs/adr/0145 (H173 VQ-A): a controller suppresses one conflict alert at the Position they act as, or restores it.
    if (msg.type === 'efsp-conflict-suppress') {
      ws.send(JSON.stringify(this._conflictSuppress(session, msg)));
      return;
    }

    // Per-airport ATIS config (runway / info letter / manual wx) —
    // same squadron-wide-config deal, keyed by airport (msg.key) instead of
    // a single flat object.
    if (msg.type === 'aptConfigSet') {
      if (this._aptConfig.setAptConfig(msg.key, msg)) this._broadcast(this._aptConfigMsg());
      return;
    }
    // An airport's ATIS frequency (docs/wip/DES-SSOT-P05-FREQ.md §5.4): aptConfigSet's gate, any connected session.
    if (msg.type === 'aptAtisFrequencySet') {
      this._setAtisFrequency(ws, session, msg).catch(err => log.error('ATIS frequency set failed', { error: err && err.message }));
      return;
    }

    if (typeof msg.trackId === 'undefined') return;
    const id = String(msg.trackId);

    switch (msg.type) {
      case 'declare':
        this._collabStore.declare(id, msg.state, session.who);
        break;
      case 'clearDeclare':
        this._collabStore.clearDeclare(id);
        break;
      // A tag: the name a controller gives a contact nothing else identifies.
      // A correlated flight's callsign beats it (docs/adr/0059).
      case 'rename':
        if (typeof msg.name === 'string') {
          this._collabStore.rename(id, msg.name.slice(0, MAX_NAME_LEN), session.who);
        }
        break;
      case 'clearRename':
        this._collabStore.clearRename(id);
        break;
      default:
        return;
    }
    // Mutation lands on the next 500ms tick for every connected client
    // (including the sender) — no need to special-case an immediate echo.
  }

  /**
   * A controller's suppress or restore of one conflict alert (docs/adr/0145): the session must be Primary at the acting
   * Position (the session binding of docs/adr/0029), and the alert current, in its picture and shown at that Position. It
   * applies at every Position the session is Primary at where the alert is shown (docs/adr/0147: one person, one
   * acknowledgement), never at another session's. On success every session is sent its alerts again, so the alert stops
   * flashing at once rather than on the next tick.
   */
  _conflictSuppress(session, msg) {
    const refuse = (reason, detail) => conflictSuppressAck(msg, { ok: false, reason, detail });
    if (typeof msg.conflictId !== 'string' || typeof msg.suppress !== 'boolean' || typeof msg.actingPositionId !== 'string') {
      return refuse('VALIDATION_ERROR', 'a conflict suppress names the conflict, the acting Position and suppress true or false');
    }
    if (!this._conflictAlert) return refuse('VALIDATION_ERROR', 'this server raises no conflict alerts');
    const positions = (session && session.coverage && session.coverage.signedOnPositions) || [];
    const position = positions.find(p => p.positionId === msg.actingPositionId && p.isPrimary);
    if (!position) return refuse('NOT_HOLDING_POSITION', `you are not Primary at ${msg.actingPositionId}, select it before suppressing an alert`);
    const seen = (session && session.lastSent) || new Map();
    if (!msg.conflictId.split('|').every(id => seen.has(id))) return refuse('NOT_FOUND', 'that conflict alert is not in your picture');
    const alsoAt = positions.filter(p => p.isPrimary && p !== position).map(p => ({ facilityId: p.facilityId, positionId: p.positionId }));
    const result = this._conflictAlert.setSuppressed(msg.conflictId, { facilityId: position.facilityId, positionId: position.positionId }, msg.suppress, session.who || session.controllerId || null, { alsoAt });
    if (result.ok) this.broadcastEfspAlerts(this._efspAlerts);
    return conflictSuppressAck(msg, result);
  }

  /** Frames directed at single sessions (radio/relay-service.js): [{session, frame}]. A closed session is skipped. */
  sendRadioRelay(out) {
    for (const { session, frame } of out || []) {
      for (const [ws, s] of this._sessions) if (s === session && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(frame));
    }
  }

  _broadcast(msg) {
    if (!this._wss) return;
    const payload = JSON.stringify(msg);
    for (const client of this._wss.clients) {
      if (client.readyState === WebSocket.OPEN && mayReceive(this._sessions.get(client), msg)) client.send(payload);
    }
  }
}

module.exports = WsHub;
