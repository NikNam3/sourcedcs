'use strict';
import { markEfspChanged } from './panels/efsp/efsp-change-bus.js';
import { kinematics, projectPos, verticalFpm } from './geo.js';
import { atcBlockLines, atcEmergencyTag, receivedCodeText } from './track-label.js';
import { getEfspPositionLetter, alertsForTrack, isAlertSuppressed, alertFlashMs } from './panels/efsp/efsp-state.js';
import { aroundOf, contactFacts, destinationOf, flowOf } from './panels/flight/contact-facts.js';
import { crossingTexts } from './panels/flight/fact-text.js';
import { flightByTrack, flightHats } from './panels/flight/flight-store.js';
import { grantRequest } from './panels/flight/strip-actions.js';
import { atcRelation } from './atc-relation.js';
import { atpaBlockSeg } from './atpa-display.js';
import { coverageDatalink, coverageRadars, history, lastSweepMs, tracks } from './picture.js';
import { centerBlockLines } from './maps/center-label.js';
import { groundBox } from './maps/ground-symbols.js';
import { boxColour, groundBlockLines } from './maps/ground-traffic.js';
import { readyViews } from './maps/views.js';
import { getScale } from './scope-constants.js';
import { settings } from './settings.js';

// The ATC scope in the STARS scheme (crc-sync's docs/adr/0088; decisions H5,
// H41 variant B, H47, H48, H50, H71).
//
// crc-sync says per contact which scheme draws it (`scheme: 'TACTICAL'|'ATC'`,
// its presentation.js). A TACTICAL contact is drawn exactly as before. An ATC
// contact is drawn the way a STARS scope draws it, and what a STARS scope
// shows depends on the controller's RELATION to the aircraft rather than on
// whose side it is:
//
//   mine                        white Full Data Block (FDB), my letter
//   being handed to me          flashing white FDB, the sender's letter
//   pointed out to me           flashing yellow FDB with `PO`
//   someone else's              green Partial Data Block (PDB), their letter
//   nobody's, squawking         green Limited Data Block (LDB), `*`
//   nobody's, primary only      no block, `+`
//
// atc-relation.js works the relation out from the flight bound to the contact,
// as far as this session sees it (one it does not see is nobody's). This file
// holds the few pieces of LOCAL UI state STARS keeps per scope: what this
// controller has acknowledged or clicked down. None of it
// is synced; each scope acknowledges for itself, as on STARS. The text of a
// block is track-label.js's (atcBlockLines); geojson.js and map-setup.js draw
// it.

// ── Colours (H41 variant B, and A for the black scope) ────────────────────
//
// MAP  — the app's dark map ("ATC map background" on): the approved variant B
//        values, softened for a non-black background, with a text halo.
// BLACK — the setting off: strict STARS, the measured TCW values (FAA
//        DOT/FAA/TC-08/15 Table 1), no halo. This is the cited palette.
// [SOURCE-DEFINED] (docs/adr/0088, H41/H71) — the MAP palette is our softened
// variant of the BLACK one, chosen for the dark map; it is not a STARS value.
// `caution` (amber, both palettes) is ours too, kept for the strip's probe mark's family; no TCW value exists for it.
export const ATC_PALETTES = {
  MAP: {
    name: 'MAP', own: '#E6E6E6', other: '#3CE63C', pointout: '#FFFF00', alert: '#FF3C3C', sa: '#FFFF00', caution: '#E0A83C',
    target: '#1E78FF', targetOpacity: 0.8, otherOpacity: 0.8, halo: 1,
    history: ['#1E50C8', '#4646AA', '#323282', '#34347A', '#2A2A6A'], historyOpacity: 0.7,
  },
  BLACK: {
    name: 'BLACK', own: '#FFFFFF', other: '#00FF00', pointout: '#FFFF00', alert: '#FF0000', sa: '#FFFF00', caution: '#FFB000',
    target: '#1E78FF', targetOpacity: 1, otherOpacity: 1, halo: 0,
    history: ['#1E50C8', '#4646AA', '#323282', '#28286E', '#1E1E5A'], historyOpacity: 1,
  },
};
// CENTER — the Center map (docs/adr/0200), EuroScope's: mine cyan, another's grey, what is offered to me orange. Cyan, because green
//        means "another's" on a STARS scope.
ATC_PALETTES.CENTER = {
  name: 'CENTER', own: '#5fe3f2', other: '#9a9a9a', offer: '#f0a060', pointout: '#f0a060', alert: '#ff3c3c', sa: '#ffff00', caution: '#e0a83c',
  target: 'rgba(0,0,0,0)', targetOpacity: 0, otherOpacity: 1, halo: 1, history: [], historyOpacity: 1,
};
// APPROACH — the Approach map: STARS on black, with the Center map's colours for whose flight it is (human), so a colour means one thing.
ATC_PALETTES.APPROACH = { ...ATC_PALETTES.BLACK, name: 'APPROACH', own: ATC_PALETTES.CENTER.own, other: ATC_PALETTES.CENTER.other,
  offer: ATC_PALETTES.CENTER.offer, pointout: ATC_PALETTES.CENTER.pointout };
// GROUND — the Ground map (docs/adr/0201): white on the colour of a departure or an arrival.
ATC_PALETTES.GROUND = { ...ATC_PALETTES.CENTER, name: 'GROUND', own: '#ffffff', other: '#ffffff', halo: 0 };
export const ATC_DIM_GRAY = '#8C8C8C';

// [SOURCE-DEFINED] (docs/adr/0088, H41/H71) — the timings below are ours: STARS
// publishes no blink or time-share period we could cite, and the coast rule is
// our model of "missed returns".
export const ATC_SENDER_BLINK_MS = 5000;   // an accepted handoff / point-out blinks this long at the sender
export const ATC_TIMESHARE_MS = 2000;      // ground speed and type alternate this often (approximation)
const ATC_COAST_SWEEPS = 2;         // a correlated track coasts after missing this many ATC sweeps
const ATC_COAST_FALLBACK_MS = 6000; // when no ATC radar says how often it sweeps
export const ATC_ALERT_FLASH_MS = 5000; // until crc-sync's efsp-alerts says its display.flashSec

// The line-0 text of each alert kind (TC-17-61), the display map: which alert stands is crc-sync's. CA/MCI are one tag;
// the runway safety logic (RUNWAY) is the tower's box and octagons, not line 0.
const LINE0_TAG = { CA: 'CA', MCI: 'MCI', LA: 'LA', ARV: 'RWY' };
const LINE0_ORDER = ['LA', 'ARV'];

// ── Local UI state (per scope, never synced) ──────────────────────────────
const _atcAcked = new Set();    // 'AL:<alert id>', 'EM:<trackId>:<tag>', 'UN:<point-out id>'
const _atcFirstSeen = new Map(); // the same keys -> when this scope first drew the item (its flash runs from then)
const _atcSeen = new Map();     // point-out id -> { state, from, changedAt } — its states as this scope saw them
const _atcStage = new Map();    // 'HO:<flightId>' / 'PO:<point-out id>' -> click-down stage
const _atcExpanded = new Set(); // trackIds whose PDB this controller opened into an FDB
const _atcOwnerSeen = new Map(); // flightId -> { mine, transferredAt }

/**
 * Records a point-out's state as this scope sees it, and when it last changed. A change this scope saw happen (PROPOSED
 * -> APPROVED) is what may blink; one that was already so when the scope first looked is old news and must not —
 * otherwise every reconnect would flash every point-out ever approved.
 */
function _observe({ id, state }, now) {
  const seen = _atcSeen.get(id);
  if (!seen) { const first = { state, from: null, changedAt: null }; _atcSeen.set(id, first); return first; }
  if (seen.state !== state) { seen.from = seen.state; seen.state = state; seen.changedAt = now; }
  return seen;
}

/** When this scope saw the point-out leave PROPOSED, or null. */
function _answeredAt(pointOut, now) {
  const seen = _observe(pointOut, now);
  return seen.from === 'PROPOSED' ? seen.changedAt : null;
}

/**
 * What the scope draws for one contact: its block kind and colour, its
 * position character, and the indicators around its text.
 *
 * @param {object} t
 * @param {object} rel  atcRelation()
 * @param {object} env
 * @param {object} env.palette    ATC_PALETTES entry
 * @param {number} env.now        local ms, for blink windows
 * @param {{id:string, kind:string, suppressed?:boolean}[]} [env.alerts]  crc-sync's alerts naming this track (efsp-alerts)
 * @param {string} [env.flightMark]  'EM' or 'MF' from the flight's emergency fact (strip-marks.js scopeMarkOf), or ''
 * @param {number} [env.flashMs]  how long a new line-0 item flashes (crc-sync alerting.json display.flashSec)
 * @param {boolean} env.coast
 */
export function atcView(t, rel, env) {
  const P = env.palette;
  const now = env.now;
  const id = String(t.id);
  const hasSsr = (t.sources || []).includes('SSR');
  const flashMs = env.flashMs ?? ATC_ALERT_FLASH_MS;
  // TC-17-61: a new item flashes "for a limited amount of time, before turning steady", or until acknowledged.
  const flashing = (key) => {
    if (!_atcFirstSeen.has(key)) _atcFirstSeen.set(key, now);
    return !_atcAcked.has(key) && now - _atcFirstSeen.get(key) < flashMs;
  };
  // crc-sync's docs/adr/0145: a suppressed alert is not drawn at that Position (5-14-6 c.1 "suppress the display").
  const alerts = (env.alerts || []).filter(a => !a.suppressed && LINE0_TAG[a.kind]);

  const line0 = [];
  const em = atcEmergencyTag(t) || (env.flightMark === 'EM' ? 'EM' : '');
  if (em) line0.push({ text: em, color: P.alert, blink: flashing(`EM:${id}:${em}`) });
  // crc-sync's docs/adr/0118: CA and MCI are one tag, CA when the track is in both.
  const conflicts = alerts.filter(a => a.kind === 'CA' || a.kind === 'MCI');
  if (conflicts.length) {
    const tag = conflicts.some(a => a.kind === 'CA') ? 'CA' : 'MCI';
    line0.push({ text: tag, color: P.alert, blink: conflicts.map(a => flashing(`AL:${a.id}`)).some(Boolean) });
  }
  for (const kind of LINE0_ORDER) {
    const of = alerts.filter(a => a.kind === kind);
    if (of.length) line0.push({ text: LINE0_TAG[kind], color: P.alert, blink: of.map(a => flashing(`AL:${a.id}`)).some(Boolean) });
  }
  if (env.flightMark === 'MF') line0.push({ text: 'MF', color: P.sa, blink: flashing(`EM:${id}:MF`) });
  if (t.iffOverride === 'hostile') line0.push({ text: 'SA', color: P.sa, blink: false }); // H47: steady
  const forced = !!em || alerts.length > 0 || env.flightMark === 'MF';

  let kind; let color = P.other; let blinkBlock = false;
  const l1Suffix = [];
  let recipient = '';
  let posChar;

  if (!rel.associated) {
    kind = hasSsr ? 'LDB' : 'NONE';
    posChar = hasSsr ? '*' : '+';
  } else {
    posChar = rel.ownerLetter || '*';

    // Point-out to me: flashing yellow while proposed; steady yellow once
    // accepted, then a click to green, a click to a PDB (stages 1, 2, 3).
    let poStage = null;
    if (rel.poIn) {
      const approvedAt = _answeredAt(rel.poIn, now);
      if (rel.poIn.state === 'PROPOSED') poStage = 0;
      else poStage = approvedAt != null ? (_atcStage.get(`PO:${rel.poIn.id}`) || 1) : 3;
    }
    // Handed off by me and accepted: blinks white for a few seconds, then
    // stays a white FDB until clicked green, then a PDB (stages 0, 1, 2).
    let hoStage = null;
    if (rel.transferredAt != null) {
      hoStage = _atcStage.get(`HO:${rel.flightId}`) || 0;
      if (hoStage === 0 && now - rel.transferredAt < ATC_SENDER_BLINK_MS) blinkBlock = true;
    }

    if (rel.handoffIn) { kind = 'FDB'; color = P.offer ?? P.own; blinkBlock = true; }
    else if (poStage != null && poStage <= 1) { kind = 'FDB'; color = P.pointout; blinkBlock = poStage === 0; l1Suffix.push({ text: 'PO' }); }
    else if (rel.mine) { kind = 'FDB'; color = P.own; }
    else if (hoStage != null && hoStage <= 1) { kind = 'FDB'; color = hoStage === 0 ? P.own : P.other; }
    else if (poStage === 2 || forced || _atcExpanded.has(id)) { kind = 'FDB'; color = P.other; }
    else { kind = 'PDB'; color = P.other; }

    if (rel.handoffOut) recipient = rel.handoffOut.recipientLetter;
    if (rel.poOut) {
      const { id: poId, state, recipientLetter } = rel.poOut;
      const at = _answeredAt(rel.poOut, now);
      if (state === 'PROPOSED') l1Suffix.push({ text: `PO${recipientLetter}` });
      else if (state === 'APPROVED') {
        if (at != null && now - at < ATC_SENDER_BLINK_MS) l1Suffix.push({ text: 'PO', blink: true });
      } else if (at != null && !_atcAcked.has(`UN:${poId}`)) l1Suffix.push({ text: 'UN', blink: true });
    }
  }

  const fdb = kind === 'FDB';
  return {
    kind, color, blinkBlock, line0, l1Suffix, recipient,
    coast: !!env.coast && rel.associated,
    posChar,
    posColor: fdb ? color : P.other,
    opacity: fdb ? 1 : P.otherOpacity,
    disc: !(env.coast && rel.associated),
  };
}

/**
 * Remembers whether each flight was mine, and stamps `rel.transferredAt` when this scope sees one stop being mine: an
 * accepted handoff or a move inside the Facility, which STARS shows with the sender's blink. One that was another's when
 * the scope first looked stays null. Impure on purpose (local UI state); atcRelation stays pure.
 */
export function atcNoteOwnership(rel, now) {
  rel.transferredAt = null;
  if (!rel.associated) return rel;
  const seen = _atcOwnerSeen.get(rel.flightId);
  if (rel.mine) {
    _atcOwnerSeen.set(rel.flightId, { mine: true, transferredAt: null });
    _atcStage.delete(`HO:${rel.flightId}`);
    return rel;
  }
  if (!seen) _atcOwnerSeen.set(rel.flightId, { mine: false, transferredAt: null });
  else if (seen.mine) { seen.mine = false; seen.transferredAt = now; }
  rel.transferredAt = _atcOwnerSeen.get(rel.flightId).transferredAt;
  return rel;
}

// ── The session and the background ────────────────────────────────────────

/** Every radar this controller looks through is an ATC radar, and there is no datalink (H50: an ATC-only session). */
export function atcOnlySession() {
  const radars = coverageRadars;
  const datalink = coverageDatalink;
  return radars.length > 0 && radars.every(r => r.presentation === 'ATC') && !datalink;
}

/** The black strict-STARS scope: the personal setting is off, and only while the session is ATC-only (H71, question 1). */
export function atcBlackScope() {
  const s = settings || {};
  return s.atcMapBackground === false && atcOnlySession();
}

export function atcPalette() { return atcBlackScope() ? ATC_PALETTES.BLACK : ATC_PALETTES.MAP; }

// ── The picture, as geojson.js asks for it ────────────────────────────────

/** The contact's flight as this session sees it, or null, and this controller's relation to it. */
function _flightOf(id, now) {
  const record = flightByTrack(String(id));
  const rel = atcRelation(record, aroundOf(record), new Set(flightHats()), getEfspPositionLetter);
  return { record, rel: atcNoteOwnership(rel, now) };
}

/** How long after its last return a correlated ATC contact starts to coast. */
export function atcCoastAfterMs() {
  const radars = coverageRadars;
  const sweeps = radars.filter(r => r.presentation === 'ATC' && Number.isFinite(r.sweepMs)).map(r => r.sweepMs);
  return sweeps.length ? ATC_COAST_SWEEPS * Math.max(...sweeps) : ATC_COAST_FALLBACK_MS;
}

/**
 * Everything the map needs to draw one ATC contact. Coasting (H41 S6, a
 * correlated contact whose returns stopped) moves the symbol and block to the
 * dead-reckoned position, for as long as the app keeps the contact at all
 * (its fade window).
 */
/** Where the flight goes, for the Center map's label: its next fix and the Position whose airspace comes next are crc-sync's (`ahead`). */
function goingTo(record) {
  if (!record) return {};
  return { destination: destinationOf(record), next: record.ahead?.fix ?? '', nextPosition: record.ahead?.position ?? '', crossings: crossingTexts(record) };
}

/** The acknowledgement key of the code a flight's contact squawks while it is not the assigned one (5-4-6 e), or null. */
function receivedKey(t, assignedCode) {
  const code = assignedCode && t.label?.callsign ? receivedCodeText(t, assignedCode) : '';
  return code ? `RC:${t.id}:${code}` : null;
}

/** @param {object} [palette] the map's; a Center map's also gives the block EuroScope's text */
export function atcDisplay(id, t, now = Date.now(), palette = atcPalette()) {
  const { record, rel } = _flightOf(id, now);
  const sinceReturn = now - (lastSweepMs.get(id) || now);
  const coast = rel.associated && sinceReturn > atcCoastAfterMs();

  let lat = t.lat; let lon = t.lon;
  const hist = (history.get && history.get(id)) || [];
  if (coast) {
    const { heading, speedMs } = kinematics(hist);
    if (speedMs > 0) [lat, lon] = projectPos(t.lat, t.lon, heading, speedMs * (sinceReturn / 1000));
  }

  const forTrack = alertsForTrack(id);
  const alerts = forTrack.map(a => ({ id: a.id, kind: a.kind, suppressed: isAlertSuppressed(a) }));
  const facts = contactFacts(record);
  const view = atcView(t, rel, { palette, now, alerts, flightMark: facts.flightMark, flashMs: alertFlashMs(), coast });

  const speedKt = kinematics(hist).speedKt;
  const rc = receivedKey(t, facts.assignedCode);
  const receivedFlash = rc && !_atcAcked.has(rc) ? palette.own : null;
  const atpa = atpaBlockSeg(forTrack.map(a => ({ ...a, suppressed: isAlertSuppressed(a) })), id, palette);
  const info = { speedKt, ...facts, receivedFlash, atpa, white: palette.own };
  if (palette === ATC_PALETTES.CENTER) {
    const more = { ...info, ...goingTo(record), fpm: verticalFpm(hist) };
    return { id, lat, lon, rel, view, palette, lines: centerBlockLines(t, view, more), openLines: centerBlockLines(t, view, more, true) };
  }
  if (palette === ATC_PALETTES.GROUND) {
    const more = { ...info, flow: flowOf(record) };
    return { id, lat, lon, rel, view, palette, box: groundBox(boxColour(more.flow)), lines: groundBlockLines(t, view, more), openLines: groundBlockLines(t, view, more, true) };
  }
  const lines = atcBlockLines(t, view, { ...info, typePhase: Math.floor(now / ATC_TIMESHARE_MS) % 2 === 1 });
  return { id, lat, lon, rel, view, palette, lines };
}

// ── Clicks on a contact, its target or its block alike (map-interactions.js) ──

/**
 * A click on an ATC target, as STARS uses it: accept what is offered to me,
 * acknowledge what is blinking, step a finished exchange down, else toggle the
 * PDB open into an FDB and back. Returns what it did, for tests and logs.
 */
export function atcTargetClick(id, now = Date.now()) {
  const t = tracks.get(String(id));
  if (!t) return 'NONE';
  const { record, rel } = _flightOf(id, now);
  return atcApplyClick(t, rel, now, {
    accept: (request) => grantRequest(request.to, request),
    alerts: alertsForTrack(id).filter(a => !isAlertSuppressed(a)).map(a => a.id),
    flightMark: contactFacts(record).flightMark,
    receivedKey: receivedKey(t, contactFacts(record).assignedCode),
  });
}

/**
 * The ATC contacts with their coasting state, for the Coast/Suspend list: callsign, whether this controller works it,
 * whether it coasts, and the time since its last radar return.
 * @returns {{ id:string, callsign:string, mine:boolean, coast:boolean, sinceMs:number }[]}
 */
export function coastingTracks(now = Date.now()) {
  const out = [];
  for (const [id, t] of tracks) {
    if (t.scheme !== 'ATC') continue;
    const { rel } = _flightOf(id, now);
    const sinceMs = now - (lastSweepMs.get(id) || now);
    out.push({ id, callsign: t.label?.callsign || t.label?.trackNumber || id, mine: !!rel.mine, coast: !!rel.associated && sinceMs > atcCoastAfterMs(), sinceMs });
  }
  return out;
}

/** atcTargetClick's decision, with the effects passed in (testable). */
export function atcApplyClick(t, rel, now, { alerts = [], flightMark = '', receivedKey: rc = null, accept = () => {} } = {}) {
  const id = String(t.id);
  if (rel.handoffIn) { accept(rel.handoffIn); return 'ACCEPT_HANDOFF'; }
  if (rel.poIn && rel.poIn.state === 'PROPOSED') { accept(rel.poIn.request); return 'ACCEPT_POINT_OUT'; }

  // vNAS / STARS: a click on the track acknowledges every red and yellow item of it at once (the tone, the flash).
  const em = atcEmergencyTag(t) || (flightMark === 'EM' ? 'EM' : '');
  const keys = [...(em ? [`EM:${id}:${em}`] : []), ...alerts.map(a => `AL:${a}`), ...(flightMark === 'MF' ? [`EM:${id}:MF`] : []), ...(rc ? [rc] : [])];
  const unacked = keys.filter(k => !_atcAcked.has(k));
  if (unacked.length) { for (const k of unacked) _atcAcked.add(k); return 'ACK_ALERT'; }
  if (rel.poOut?.state === 'REFUSED' && _answeredAt(rel.poOut, now) != null && !_atcAcked.has(`UN:${rel.poOut.id}`)) {
    _atcAcked.add(`UN:${rel.poOut.id}`); return 'ACK_UNABLE';
  }

  if (rel.transferredAt != null) {
    const key = `HO:${rel.flightId}`;
    const stage = _atcStage.get(key) || 0;
    if (stage < 2) { _atcStage.set(key, stage + 1); return stage === 0 ? 'HANDOFF_GREEN' : 'HANDOFF_PDB'; }
  }
  if (rel.poIn?.state === 'APPROVED' && _answeredAt(rel.poIn, now) != null) {
    const key = `PO:${rel.poIn.id}`;
    const stage = _atcStage.get(key) || 1;
    if (stage < 3) { _atcStage.set(key, stage + 1); return stage === 1 ? 'POINT_OUT_GREEN' : 'POINT_OUT_PDB'; }
  }

  if (_atcExpanded.has(id)) { _atcExpanded.delete(id); return 'COLLAPSE'; }
  if (rel.associated && !rel.mine) { _atcExpanded.add(id); return 'EXPAND'; }
  return 'NONE';
}

export function _resetAtcScopeForTest() {
  _atcAcked.clear(); _atcFirstSeen.clear(); _atcSeen.clear(); _atcStage.clear(); _atcExpanded.clear(); _atcOwnerSeen.clear();
}

// ── The redraw clock and the background ───────────────────────────────────
//
// An ATC scope changes with time even when nothing arrives: blinks, the
// speed/type time-share, the post-accept blink window, coasting. So while any
// ATC contact is on the map, the map is redrawn on the same 500 ms beat as
// the app's own pulse. The black background is applied here too, so a change
// of Positions (coverage) or of the setting takes effect on the next beat.
let _atcBlackApplied = null;

export function atcTick() {
  if (!readyViews().length) return;
  const black = atcBlackScope();
  if (black !== _atcBlackApplied) {
    // Set after applying: restoring the theme marks the background dirty
    // (applyMapTheme -> atcBackgroundDirty), and that must not loop.
    markEfspChanged('atcBackground');
    _atcBlackApplied = black;
  }
  // The block follows the app's label scale (applyScale sets it on the
  // tactical label layer only).
  for (const { map } of readyViews()) {
    if (!map.getLayer('atc-labels') || !map.getLayer('unit-labels')) continue;
    const size = map.getLayoutProperty('unit-labels', 'text-size');
    if (size !== map.getLayoutProperty('atc-labels', 'text-size')) {
      map.setLayoutProperty('atc-labels', 'text-size', size);
      map.setLayoutProperty('atc-symbols', 'text-size', size);
      map.setLayoutProperty('center-targets', 'icon-size', getScale());
    }
  }
  for (const t of tracks.values()) {
    if (t.scheme === 'ATC') { markEfspChanged('map'); return; }
  }
}

/** Forces the background to be re-applied on the next beat (after the base theme repainted it). */
export function atcBackgroundDirty() { _atcBlackApplied = null; }
