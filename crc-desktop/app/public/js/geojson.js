'use strict';
import { NM_M, haversineM, kinematics, projectPos, verticalFpm } from './geo.js';
import { getIff, iffColor } from './iff.js';
import {
  atcAssignedText, emergencyColor, infoLine, isAir, remarksColor, remarksLabelText, shouldLabel, trackCodeTag, trackEmergency, trackIsIdent, trackName
} from './track-label.js';
import { boxEdgeDistPx, labelBoxPx, labelNudgePx } from './label-box.js';
import { ATC_PALETTES, atcDisplay, atcPalette } from './atc-scope.js';
import { centerSymbol, LABEL_BOX } from './maps/center-symbols.js';
import { groundHeading, groundShows, TARGET_COLOUR, TRAIL_COLOURS } from './maps/ground-traffic.js';
import { groundSymbol } from './maps/ground-symbols.js';
import { isGroundType, isRadarType, isTacticalType } from './maps/map-types.js';
import { contactFacts, selectedTrack } from './panels/flight/contact-facts.js';
import { flightByTrack } from './panels/flight/flight-store.js';
import { oncePerName } from './published-points.js';
import { PUBLISHED_NAME_LAYERS } from './published-points-layer.js';
import { losVisibleRangeM } from './los.js';
import { getAllEfspConflicts, conflictAlertsForTrack, isAlertSuppressed } from './panels/efsp/efsp-state.js';
import {
  CRC_RANGE_M, FADE_DURATION_MS, getLabelHalfW, getLeaderIconGap, getScale, getTextSizePx, HISTORY_MAX, LABEL_EDGE_MARGIN, MIN_SPD_KT_PPL, STALE_MS, TEXT_OFFSET_EM
} from './scope-constants.js';
import { _pulseBright, approachRwyCourse, approachRwyCourseTrue, centerlines, grpcStatus, lastUpdateMs, selectedApt, selectedRef } from './view-state.js';
import {
  coverageApproachFor, getActiveRadars, getBullseye, history, lastSweepMs, latestFromServer, missionData, tracks, zeroSpeedSinceMs
} from './picture.js';
import { litField, step } from './maps/label-machine.js';
import { updateGroundLook } from './maps/ground-look.js';
import { routeAheadOf, routeFeatures } from './maps/route-times.js';
import { standpointOf } from './maps/top-down.js';
import { lookOf, readyViews, setSourceData, visibleViews } from './maps/views.js';
import { updateZoomLimits } from './maps/zoom-limits.js';
import { settings } from './settings.js';
import { drawingGeometry } from './drawing-geometry.js';
import { markEfspChanged, onEfspChanged } from './panels/efsp/efsp-change-bus.js';

// ── GeoJSON builders ───────────────────────────────────────────────────────
// All functions return FeatureCollections ready for MapLibre setData().

function trackOpacity() {
  if (grpcStatus === 'disconnected') return 0.25;
  if (grpcStatus === 'reconnecting' && lastUpdateMs != null && Date.now() - lastUpdateMs > STALE_MS) return 0.5;
  return 1.0;
}

function trackColor(track) {
  return iffColor(getIff(track));
}

/** The data block's second line, from the track history's speed and climb. */
function infoLine_(t, hist) {
  const { speedKt } = kinematics(hist);
  return infoLine(t, speedKt, verticalFpm(hist));
}

// ── Assigned values and alerts in the data block (docs/adr/0058) ───────────
const ALERT_COLOR_BAD = '#ff8a4c';
const ALERT_COLOR_ATTN = '#e0a83c';
const ALERT_COLOR_SUPPRESSED = '#8c8c8c'; // crc-sync's docs/adr/0145: a suppressed CA, grey (atc-scope.js's ATC_DIM_GRAY)

/**
 * The one alert tag a data block leads with: the short-term conflict (crc-sync docs/adr/0118, 0145; a suppressed one
 * keeps a grey tag). The conformance, refueling and airspace-entry tags went with the old Board (stage 2; stage 4
 * rebuilds them on facts, ruling 1A).
 */
function buildAlertTag(trackId) {
  const all = conflictAlertsForTrack(trackId);
  const conflicts = all.filter(c => !c.suppressed);
  // crc-sync's docs/adr/0118: an MCI is shown like a CA, named MCI; a CA wins when the track is in both.
  if (conflicts.length) return { tag: conflicts.every(c => c.kind === 'MCI') ? 'MCI' : 'CA', color: ALERT_COLOR_BAD };
  if (all.length) return { tag: all.every(c => c.kind === 'MCI') ? 'MCI' : 'CA', color: ALERT_COLOR_SUPPRESSED };
  return { tag: '', color: ALERT_COLOR_ATTN };
}

/**
 * Each short-term conflict drawn on the scope: both predicted paths, the line
 * between their closest points, and a marker there with the countdown. The
 * paths and the line (T30) and the marker are per-controller switches (Settings
 * → RADAR); the data block's CA is the alert and always drawn.
 */
export function buildConflictAlertOverlay() {
  const features = [];
  const conflicts = getAllEfspConflicts();
  const now = (id) => tracks.get(String(id)) || latestFromServer.get(String(id));
  const paths = settings.conflictAlertPaths !== false;
  const marker = settings.conflictAlertMarker === true;
  for (const c of conflicts) {
    // crc-sync's docs/adr/0145: a suppressed alert draws nothing on the scope; its grey tag is on the labels.
    if (isAlertSuppressed(c)) continue;
    const a = paths && now(c.a);
    const b = paths && now(c.b);
    if (a) features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[a.lon, a.lat], [c.aAt.lon, c.aAt.lat]] }, properties: { kind: 'path' } });
    if (b) features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[b.lon, b.lat], [c.bAt.lon, c.bAt.lat]] }, properties: { kind: 'path' } });
    if (paths) features.push({ type: 'Feature', geometry: { type: 'LineString', coordinates: [[c.aAt.lon, c.aAt.lat], [c.bAt.lon, c.bAt.lat]] }, properties: { kind: 'cpa-line' } });
    if (!marker) continue;
    const clock = `${Math.floor(c.timeToCpaSec / 60)}:${String(c.timeToCpaSec % 60).padStart(2, '0')}`;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [(c.aAt.lon + c.bAt.lon) / 2, (c.aAt.lat + c.bAt.lat) / 2] },
      properties: { kind: 'cpa', label: `${clock}  ${c.minNm} NM / ${c.vertFt} ft` },
    });
  }
  return { type: 'FeatureCollection', features };
}

// Fade opacity for a track based on time since last radar sweep hit,
// or since the track first registered 0 kt airborne (stale DCS ghost tracks).
function sweepOpacity(id, baseOp) {
  const now     = Date.now();
  const grace   = settings.fadeGraceMs ?? 10000;
  const elapsed = Math.max(0, now - (lastSweepMs.get(id) || 0));

  const zeroSince   = zeroSpeedSinceMs.get(id);
  const zeroElapsed = zeroSince ? Math.max(0, now - zeroSince) : 0;

  const effective = Math.max(elapsed, zeroElapsed);
  if (effective <= grace) return baseOp;
  return baseOp * Math.max(0, 1 - (effective - grace) / FADE_DURATION_MS);
}

const LABEL_PLACE_EM = { CENTER: [5.2, -2.6], GROUND: [0, -3.2] }; // EuroScope's places: above and right of the target, on the ground straight above

// ── ATC scheme (crc-sync's docs/adr/0088) ────────────────────────────────
// A contact sent with `scheme: 'ATC'` is drawn in the STARS layout. What it
// shows is atc-scope.js's; this only turns it into features. One display per
// contact per frame, shared by the dots, the block and its leader.
// [SOURCE-DEFINED] (docs/adr/0088, H41/H71) — an engineering bound, not STARS: the number of
// text segments map-layers-tracks.js's `format` carries for one block. 24 since docs/adr/0165:
// the remarks line adds two (its line break and its text) to a worst case that already passed 16.
export const ATC_MAX_SEGMENTS = 24;
const ATC_TRANSPARENT = 'rgba(0,0,0,0)';
let _atcFrame = null;

function _isAtc(t) { return !!t && t.scheme === 'ATC'; }

/** The colours an ATC contact has on this map; without one, as the tactical map's. */
function _paletteOf(view) {
  return !view || isTacticalType(view.type) ? atcPalette() : ATC_PALETTES[view.type]; // a type of its own has a palette of its name
}

function _atcDisplayFor(id, t, view = null) {
  const now = Date.now();
  const palette = _paletteOf(view);
  if (!_atcFrame || now - _atcFrame.at > 50) _atcFrame = { at: now, byId: new Map(), placeAt: new Map() };
  const mapKey = `${palette.name}:${view?.field ?? ''}:${view?.facility ?? ''}`, key = `${mapKey}:${id}`;
  if (view && !_atcFrame.placeAt.has(mapKey)) _atcFrame.placeAt.set(mapKey, standpointOf(view, visibleViews()));
  let d = _atcFrame.byId.get(key);
  if (!d) { d = atcDisplay(id, t, now, palette, _atcFrame.placeAt.get(mapKey)); _atcFrame.byId.set(key, d); }
  return d;
}

const FT_PER_M = 3.28084;
/** The elevation of the airfield a Ground map shows, in feet. */
const _elevationOf = (view) => (missionData?.airports?.find(a => a.icao === view.field)?.elev ?? 0) * FT_PER_M;

/** A radar map shows nothing on the ground, a Ground map nothing high; and a radar map's level filter. Mine, what is offered to me, an alert, an emergency, an ident and an unknown level always show. */
function _isFilteredOut(view, id, t) {
  if (view && isGroundType(view.type)) return !groundShows(t, _elevationOf(view));
  if (!view || !isRadarType(view.type)) return false;
  if (t.onGround) return selectedTrack() !== String(id);
  if (!_isAtc(t)) return false;
  if (t.altitude?.source !== 'MODE_C') return false;
  const level = t.altitude.ft / 100;
  if (level >= view.show.low && level <= view.show.high) return false;
  const { rel, view: v } = _atcDisplayFor(id, t, view);
  return !(rel.mine || rel.handoffIn || rel.poIn || v.line0.length || v.blinkBlock || trackIsIdent(t) || selectedTrack() === String(id));
}

const _centerShape = (d) => (d.rel.associated ? 'flight' : d.view.kind === 'NONE' ? 'primary' : 'code');

/** The target's icon on a Center or Ground map, and which way it points. */
function _symbolOf(view, id, t, d) {
  if (view?.type === 'CENTER') return { symbol: centerSymbol(_centerShape(d), d.view.posColor) };
  if (!view || !isGroundType(view.type)) return { symbol: '' };
  const heading = groundHeading(id, history.get(id) ?? [], t);
  return heading === null ? { symbol: groundSymbol('still', TARGET_COLOUR) } : { symbol: groundSymbol('aircraft', TARGET_COLOUR), rotate: Math.round(heading) };
}

/** The block's segments as flat properties s0..sN / c0..cN, blink applied: MapLibre's `format` needs a fixed shape. */
function _atcSegmentProps(d) {
  const props = {};
  const flat = [];
  const add = ({ text, color, blink }) => { // neighbours that look the same are one piece
    const last = flat.at(-1);
    if (last && last.color === color && last.blink === blink) last.text += text; else flat.push({ text, color, blink });
  };
  d.lines.forEach((line, i) => {
    if (i > 0) add({ text: '\n', color: null, blink: false });
    line.forEach(add);
  });
  for (let i = 0; i < ATC_MAX_SEGMENTS; i++) {
    const seg = flat[i];
    props[`s${i}`] = seg ? seg.text : '';
    const color = seg && seg.color ? seg.color : d.view.color;
    props[`c${i}`] = seg && seg.blink && !_pulseBright ? ATC_TRANSPARENT : color;
  }
  return props;
}

const FIELD_LIT = '#ffffff';
/** An opened label's lines with the value under the pointer lit, when a click would edit it. */
const _lit = (lines, field) => (field ? lines.map(l => l.map(s => (s.field === field ? { ...s, color: FIELD_LIT } : s))) : lines);

/** The block's box, kept on the view for buildLeaders (docs/adr/0165), and the nudge that keeps its track-facing side where a base-width block's would be. */
function _noteLabelBox(view, id, lines, iconPx, anchorPx, textSizePx) {
  const box = labelBoxPx(lines, textSizePx);
  const nudgePx = labelNudgePx(box.halfW, getLabelHalfW(), anchorPx.x - iconPx.x);
  view.labelBoxes.set(id, { ...box, nudgePx });
  return [nudgePx / textSizePx, 0]; // text-offset is in ems
}

function _atcLineTexts(d) {
  return d.lines.map(line => line.map(seg => seg.text).join(''));
}

// Track dots
export function buildDots(view = null) {
  const features = [];
  const baseOp   = trackOpacity();

  for (const [id, t] of tracks) {
    if (!settings.shipsEnabled && t.domain === 'SEA') continue;
    const iffState = getIff(t);
    const hist       = history.get(id) || [];
    const { heading } = kinematics(hist);
    const emType     = trackEmergency(t);
    let   opacity    = sweepOpacity(id, baseOp);
    if (_isFilteredOut(view, id, t)) continue;
    if (_isAtc(t)) {
      const d = _atcDisplayFor(id, t, view);
      const icon = _symbolOf(view, id, t, d);
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [d.lon, d.lat] },
        properties: {
          id, scheme: 'ATC', domain: t.domain, emergency: '',
          disc: d.view.disc && !icon.symbol, ...icon, targetColor: d.palette.target, targetOpacity: d.palette.targetOpacity * opacity,
          posChar: icon.symbol ? '' : d.view.posChar, posColor: d.view.posColor, posOpacity: d.view.opacity * opacity,
          opacity,
        },
      });
      continue;
    }
    if (trackIsIdent(t)) opacity = sweepOpacity(id, baseOp) * (_pulseBright ? 1.0 : 0.3);
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [t.lon, t.lat] },
      properties: {
        id,
        scheme:         'TACTICAL',
        color:          trackColor(t),
        domain:         t.domain,
        iff:            iffState,
        opacity,
        onGround:       !!t.onGround,
        heading:        Math.round(heading),
        emergency:      emType || '',
        emergencyColor: emType ? emergencyColor(emType) : '',
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

// Trail dots
function buildTrails(view) {
  const ground = isGroundType(view.type);
  const radar = isRadarType(view.type) || ground;
  if (!radar && !settings.trailEnabled) return { type: 'FeatureCollection', features: [] };
  const features = [];
  const baseOp   = trackOpacity();

  const addDots = (hist, t, extraScale) => {
    const color = trackColor(t);
    for (let i = 0; i < hist.length - 1; i++) {
      const age     = hist.length - 1 - i;
      const trailMax = (settings.trailLength ?? HISTORY_MAX) || 1;
      const opacity = (1 - age / trailMax) * 0.55 * baseOp * extraScale;
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [hist[i].lon, hist[i].lat] },
        properties: { color, opacity: Math.max(0, opacity) },
      });
    }
  };

  for (const [id, t] of tracks) {
    if (!settings.shipsEnabled && t.domain === 'SEA') continue;
    if (t.onGround && !ground) continue; // aircraft on ground have no trail, but on their own map
    const hist = history.get(id);
    if (!hist || hist.length < 2) continue;
    if (radar && !_isAtc(t) && !settings.trailEnabled) continue;
    if (_isAtc(t)) {
      // STARS history: five blues, newest to oldest, the same for every
      // track — the trail never says who it is (docs/adr/0088).
      if (_isFilteredOut(view, id, t)) continue;
      const P = _paletteOf(view);
      const dots = radar ? view.show.history : P.history.length;
      const colour = view.type === 'CENTER' ? _atcDisplayFor(id, t, view).view.color : null; // EuroScope's: the target's own
      const fade = sweepOpacity(id, 1) * baseOp;
      for (let age = 1; age <= dots && age < hist.length; age++) {
        const pt = hist[hist.length - 1 - age];
        features.push({
          type: 'Feature',
          geometry: { type: 'Point', coordinates: [pt.lon, pt.lat] },
          properties: ground ? { color: TRAIL_COLOURS[age - 1], opacity: fade } : colour ? { color: colour, opacity: (0.9 - 0.12 * age) * fade } : { color: P.history[age - 1], opacity: P.historyOpacity * fade },
        });
      }
      continue;
    }
    addDots(hist, t, sweepOpacity(id, 1));
  }

  return { type: 'FeatureCollection', features };
}

// PPL: projected position lines
function buildPPL(view) {
  const radar = isRadarType(view.type);
  if (isGroundType(view.type) || (!settings.pplEnabled && !radar)) return { type: 'FeatureCollection', features: [] };
  const features = [];
  const durS     = settings.pplDuration;

  for (const [id, t] of tracks) {
    if (!settings.shipsEnabled && t.domain === 'SEA') continue;
    if (t.onGround) continue; // aircraft on ground have no PPL
    const atc = _isAtc(t);
    if (atc ? !radar || !view.show.vector : !settings.pplEnabled) continue; // the tactical map draws none for an ATC contact (docs/adr/0088)
    if (_isFilteredOut(view, id, t)) continue;
    const from = atc ? _atcDisplayFor(id, t, view) : t;
    const hist = history.get(id) || [];
    const { heading, speedMs, speedKt } = kinematics(hist);
    if (speedKt < MIN_SPD_KT_PPL) continue;
    const [lat2, lon2] = projectPos(from.lat, from.lon, heading, speedMs * (atc ? view.show.vector : durS));
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[from.lon, from.lat], [lon2, lat2]] },
      properties: { color: atc ? from.view.color : trackColor(t) },
    });
  }

  return { type: 'FeatureCollection', features };
}

// Leader lines — pixel-space clipping so gaps are screen-stable at any zoom.
// Start: LEADER_ICON_GAP px from the track icon.
// End:   LABEL_HALF_W px from the label anchor (clears the text).
function buildLeaders(view) {
  const { map, labelOffsets } = view;
  const features  = [];
  const baseOp    = trackOpacity();
  const iconGapPx = getLeaderIconGap();
  const labelGapPx = getLabelHalfW() + LABEL_EDGE_MARGIN;

  const decluttered = getDeclutteredIds();

  for (const [id, t] of tracks) {
    if (!settings.shipsEnabled && t.domain === 'SEA') continue;
    if (decluttered.has(id)) continue;
    if (!shouldLabel(t)) continue;

    const relOff = labelOffsets.get(id);
    if (!relOff) continue;

    const [dLat, dLon] = relOff;
    if (Math.abs(dLat) < 1e-7 && Math.abs(dLon) < 1e-7) continue;

    // An ATC block has its own colour and may sit at a coasting position.
    if (_isFilteredOut(view, id, t)) continue;
    const atc = _isAtc(t) ? _atcDisplayFor(id, t, view) : null;
    if (atc && atc.lines.length === 0) continue;
    const at = atc ? { lat: atc.lat, lon: atc.lon } : t;
    const iconPx  = map.project([at.lon, at.lat]);
    const labelPx = map.project([at.lon + dLon, at.lat + dLat]);
    // docs/adr/0165: aim at the drawn block's centre (its nudge) and stop at its edge when it is bigger than the base.
    const box = view.labelBoxes.get(id);
    if (box) labelPx.x += box.nudgePx;
    const dx  = labelPx.x - iconPx.x;
    const dy  = labelPx.y - iconPx.y;
    const len = Math.hypot(dx, dy);
    const ux = dx / len, uy = dy / len;
    const gapPx = box ? Math.max(labelGapPx, boxEdgeDistPx(ux, uy, box.halfW, box.halfH) + LABEL_EDGE_MARGIN) : labelGapPx;
    if (!(len >= iconGapPx + gapPx + 2)) continue; // too close to draw

    const startPx = [iconPx.x  + ux * iconGapPx,  iconPx.y  + uy * iconGapPx];
    const endPx   = [labelPx.x - ux * gapPx, labelPx.y - uy * gapPx];

    const start = map.unproject(startPx);
    const end   = map.unproject(endPx);

    features.push({
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: [[start.lng, start.lat], [end.lng, end.lat]],
      },
      properties: atc
        ? { color: atc.view.color, opacity: sweepOpacity(id, baseOp) * atc.view.opacity * (atc.view.blinkBlock && !_pulseBright ? 0.15 : 1) }
        : { color: trackColor(t), opacity: sweepOpacity(id, baseOp) },
    });
  }

  return { type: 'FeatureCollection', features };
}

// ── Sequential squawk declutter ───────────────────────────────────────────
// Returns the Set of track IDs whose labels should be suppressed because they
// are part of a sequential-squawk formation (e.g. 1101→1102→1103) where each
// follower is within 0.5 nm horizontally and 1 000 ft vertically of the
// previous squawk in the sequence. Only labels are hidden; icons still show.
// Needs what an SSR radar gives — a code and a Mode C altitude — so it only
// ever applies to contacts that have both.

function getDeclutteredIds() {
  if (!settings.declutter) return new Set();

  const byCode = new Map(); // numeric (octal) code -> track
  for (const [, t] of tracks) {
    if (!t.ssr || !t.ssr.code || !t.altitude) continue;
    byCode.set(parseInt(t.ssr.code, 8), t);
  }

  const hidden = new Set();
  const HORIZ_M = 0.5 * NM_M; // 0.5 nm in metres
  const VERT_FT = 1000;

  for (const [code, t] of byCode) {
    const prev = byCode.get(code - 1);
    if (!prev) continue;
    if (haversineM(t.lat, t.lon, prev.lat, prev.lon) > HORIZ_M) continue;
    if (Math.abs(t.altitude.ft - prev.altitude.ft) > VERT_FT) continue;
    hidden.add(String(t.id));
  }

  return hidden;
}

// Labels.
// All labels use geo-anchored positions so leader lines are zoom-stable.
// Non-dragged tracks: geo offset computed from em-offset at first render, stored in labelOffsets.
// Dragged tracks: labelOffsets already holds the geo offset set by the drag interaction.
// The rendered text is placed at the geo coordinate directly; its textOffset is only the sideways nudge that
// keeps a wide block's track-facing side in place (label-box.js, docs/adr/0165), [0,0] for a base-width block.
export function buildLabels(view) {
  const { map, labelOffsets } = view;
  const features    = [];
  const baseOp      = trackOpacity();
  const textSizePx  = getTextSizePx();
  const decluttered = getDeclutteredIds();
  view.labelBoxes.clear();
  view.openLabel = null;
  const [emX, emY] = LABEL_PLACE_EM[view.type] ?? TEXT_OFFSET_EM;

  for (const [id, t] of tracks) {
    if (!settings.shipsEnabled && t.domain === 'SEA') continue;
    if (decluttered.has(id)) continue; // formation follower — suppress label
    if (_isFilteredOut(view, id, t)) continue;
    const shown = _isAtc(t) ? _atcDisplayFor(id, t, view) : null;
    const opened = !!shown?.openLines && view.label.id === id; // label-machine.js: the pointer or its popup is on it
    const atc = opened ? { ...shown, lines: _lit(shown.openLines, litField(view.label)) } : shown;
    if (atc ? atc.lines.length === 0 : !shouldLabel(t)) continue; // ships only once named; ATC: no block

    // Ensure every track has a stored geo offset (compute from em-offset if not yet set)
    if (!labelOffsets.has(id)) {
      const iconPx  = map.project([t.lon, t.lat]);
      const labelPx = [
        iconPx.x + emX * textSizePx,
        iconPx.y + emY * textSizePx,
      ];
      const labelGeo = map.unproject(labelPx);
      labelOffsets.set(id, [labelGeo.lat - t.lat, labelGeo.lng - t.lon]);
    }

    const relOff     = labelOffsets.get(id);
    // The label is placed at its geo coordinate; text-offset only nudges a wide block away from its track (ADR 0165).
    if (atc) {
      // docs/adr/0088: the STARS block, from atc-scope.js / track-label.js.
      const blink = atc.view.blinkBlock && !_pulseBright ? 0.15 : 1;
      const anchor = [atc.lon + relOff[1], atc.lat + relOff[0]];
      const textOffset = _noteLabelBox(view, id, _atcLineTexts(atc), map.project([atc.lon, atc.lat]), map.project(anchor), textSizePx);
      if (opened) { const { x, y } = map.project(anchor); view.openLabel = { id, lines: atc.lines, x: x + textOffset[0] * textSizePx, y, sizePx: textSizePx }; }
      features.push({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: anchor },
        properties: {
          id, scheme: 'ATC', textOffset,
          opacity: sweepOpacity(id, baseOp) * atc.view.opacity * blink,
          halo: atc.palette.halo, box: atc.box ?? (opened ? LABEL_BOX : ''),
          ..._atcSegmentProps(atc),
        },
      });
      continue;
    }
    const coords     = [t.lon + relOff[1], t.lat + relOff[0]];
    const color      = trackColor(t);
    const opacity    = sweepOpacity(id, baseOp);

    // The data block. Every string in it comes from track-label.js.
    const air      = isAir(t);
    const hist     = history.get(id) || [];
    const csOnly   = !air || t.onGround;
    const infoLine = csOnly ? '' : infoLine_(t, hist);

    const told     = contactFacts(flightByTrack(id)); // docs/adr/0058, 0165: what the flight was told, its strip's remarks
    const code     = trackCodeTag(t, told.assignedCode);
    const { tag: alertTag, color: alertColor } = buildAlertTag(id);
    const asgnLine = csOnly ? '' : atcAssignedText(told.assigned, null);
    const rmkLine  = remarksLabelText(told.remarks);
    const callsign = trackName(t);
    const lines = [`${alertTag ? `${alertTag} ` : ''}${callsign}`, infoLine, code.text, asgnLine, rmkLine].filter(Boolean);
    const textOffset = _noteLabelBox(view, id, lines, map.project([t.lon, t.lat]), map.project(coords), textSizePx);

    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: coords },
      properties: {
        id, scheme: 'TACTICAL', callsign, infoLine,
        csColor: told.highlight ?? color,
        sqTag: code.text, sqColor: code.color || color,
        color, opacity, textOffset, alertTag, alertColor, asgnLine,
        rmkLine, rmkColor: remarksColor(),
      },
    });
  }

  const { id: onTop } = view.label;
  if (onTop) features.sort((a, b) => (a.properties.id === onTop) - (b.properties.id === onTop)); // the opened one on top
  return { type: 'FeatureCollection', features };
}

// ── Navpoints ─────────────────────────────────────────────────────────────

export function buildNavpoints() {
  if (!missionData || !missionData.waypoints || !missionData.waypoints.length)
    return { type: 'FeatureCollection', features: [] };
  return {
    type: 'FeatureCollection',
    features: oncePerName(missionData.waypoints)
      .filter(w => {
        if (!w.lat || !w.lon) return false;
        if (settings.navDeclutter  && /\d/.test(w.name || '')) return false;
        if (settings.navDeclutter5 && (w.name || '').length !== 5) return false;
        return true;
      })
      .map(w => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [w.lon, w.lat] },
        properties: { name: w.name || '' },
      })),
  };
}

// ── Drawings ──────────────────────────────────────────────────────────────

// DCS colorString is "0xAARRGGBB" (alpha first); returns CSS rgba() or null if transparent.
function dcsColorToCss(colorStr) {
  if (!colorStr) return null;
  const hex = colorStr.replace(/^0x/i, '').padStart(8, '0');
  const a = parseInt(hex.slice(0, 2), 16) / 255;
  const r = parseInt(hex.slice(2, 4), 16);
  const g = parseInt(hex.slice(4, 6), 16);
  const b = parseInt(hex.slice(6, 8), 16);
  if (a < 0.01) return null;
  return `rgba(${r},${g},${b},${a.toFixed(2)})`;
}

/** The DCS shape drawings (not the text boxes). Empty when the controller has switched "DCS drawings" off (Settings →
 *  Declutter, on by default). */
export function buildDrawings() {
  if (settings.drawingsEnabled === false || !missionData || !missionData.drawings || !missionData.drawings.length)
    return { type: 'FeatureCollection', features: [] };

  const color     = settings.lightMode ? 'rgba(40,40,40,0.85)' : 'rgba(255,255,255,0.75)';
  const fillColor = 'rgba(0,0,0,0)';
  const features = [];
  missionData.drawings.forEach((d) => {
    const geometry = drawingGeometry(d); // a text box has none: buildTextMarks() renders it
    if (geometry) features.push({ type: 'Feature', geometry, properties: { color, fillColor } });
  });
  return { type: 'FeatureCollection', features };
}

// DCS mission-editor "Text" objects (primitiveType TextBox). Kept as its own
// source/layer rather than folded into buildDrawings() so it can be toggled
// independently of shape drawings.
export function buildTextMarks() {
  if (!settings.textMarksEnabled || !missionData || !missionData.drawings || !missionData.drawings.length)
    return { type: 'FeatureCollection', features: [] };

  const color = settings.lightMode ? 'rgba(40,40,40,0.9)' : 'rgba(255,255,255,0.85)';
  const features = [];

  for (const d of missionData.drawings) {
    if (d.primitiveType !== 'TextBox' || !d.text || d.lat == null || d.lon == null) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [d.lon, d.lat] },
      properties: { text: d.text, color },
    });
  }

  return { type: 'FeatureCollection', features };
}

// Approach vector: 15 nm extended centreline from FAF to threshold.
// Shown whenever an airport is selected and a runway course has been entered.
function buildApproachVector() {
  if (!selectedApt || approachRwyCourse == null)
    return { type: 'FeatureCollection', features: [] };

  if (approachRwyCourseTrue == null) return { type: 'FeatureCollection', features: [] };
  const course     = approachRwyCourseTrue;                // aircraft course TO runway, true (airport-selector.js)
  const reciprocal = (course + 180) % 360;                 // outbound from threshold
  const FAF_M      = 15 * NM_M;

  const [fafLat, fafLon] = projectPos(selectedApt.lat, selectedApt.lon, reciprocal, FAF_M);

  const color = settings.lightMode ? 'rgba(40,40,40,0.7)' : 'rgba(255,255,255,0.5)';

  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[fafLon, fafLat], [selectedApt.lon, selectedApt.lat]] },
        properties: { color },
      },
    ],
  };
}

// Extended centerline for AP-control: independent of the topbar-driven
// buildApproachVector() above (different airport-selection state — the fields
// the airport panels show, not the topbar's selectedApt/approachRwyCourse —
// and no real runway geometry exists to unify them on). Only drawn when an
// AP radar for such a field is enabled and one of its ends is in use for
// landing (panels/airport/centerline.js).
// Distance-tick spacing in nm, coarser at low zoom so ticks don't merge into
// noise once the centerline's whole length is only a few screen pixels long.
// majorNm is always a multiple of minorNm, marking the round-number distances
// (5, 10, ...) with a longer crossbar than the fine in-between ticks.
function _extCenterlineTickPlan(zoom) {
  if (zoom >= 11) return { minorNm: 1, majorNm: 5 };
  if (zoom >= 9)  return { minorNm: 2, majorNm: 10 };
  if (zoom >= 7)  return { minorNm: 5, majorNm: 10 };
  return { minorNm: 10, majorNm: 20 };
}

export const buildExtendedCenterline = (zoom) => ({ type: 'FeatureCollection', features: centerlines.flatMap(c => _centerlineOf(c, zoom)) });

function _centerlineOf({ apt, trueDeg }, zoom) {
  // Only drawn for an airfield whose approach radar we are actually looking
  // through. Asked by airport rather than by radar id, because the id used to
  // be built here as `'app:' + name` and crc-sync's CVN approach radars once
  // shared that prefix (its docs/adr/0042 renamed them `cvapp:`).
  if (!coverageApproachFor(apt.name)) return [];

  // True: the runway end's own true heading from the Facility's file, which
  // crc-sync answers for an end it knows (docs/adr/0139), else the runway
  // number as magnetic, converted by crc-sync (panels/airport/centerline.js).
  const reciprocal  = (trueDeg + 180) % 360;

  const lengthNm = settings.extCenterlineNm || 25;
  const lengthM  = lengthNm * NM_M;
  const [startLat, startLon] = projectPos(apt.lat, apt.lon, reciprocal, lengthM);
  const color = settings.lightMode ? 'rgba(40,40,40,0.7)' : 'rgba(255,255,255,0.5)';

  const features = [{
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: [[startLon, startLat], [apt.lon, apt.lat]] },
    properties: { color, kind: 'centerline' },
  }];

  const { minorNm, majorNm } = _extCenterlineTickPlan(zoom);
  const MINOR_HALF_WIDTH_M = 350; // ~0.19 nm each side — fine in-between ticks
  const MAJOR_HALF_WIDTH_M = 700; // ~0.38 nm each side — round-number ticks (5, 10, ...)

  for (let i = 1; i * minorNm < lengthNm; i++) {
    const d       = i * minorNm;
    const isMajor = (i * minorNm) % majorNm === 0; // majorNm is always a multiple of minorNm
    const halfWidthM = isMajor ? MAJOR_HALF_WIDTH_M : MINOR_HALF_WIDTH_M;
    const [tLat, tLon] = projectPos(apt.lat, apt.lon, reciprocal, d * NM_M);
    const [aLat, aLon] = projectPos(tLat, tLon, (trueDeg + 90) % 360, halfWidthM);
    const [bLat, bLon] = projectPos(tLat, tLon, (trueDeg + 270) % 360, halfWidthM);
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[aLon, aLat], [bLon, bLat]] },
      properties: { color, kind: 'tick' },
    });
  }

  return features;
}

function _makeRing(lat, lon, radiusM, ringType) {
  const coords = [];
  for (let i = 0; i <= 72; i++) {
    const [rlat, rlon] = projectPos(lat, lon, (i / 72) * 360, radiusM);
    coords.push([rlon, rlat]);
  }
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: coords },
    properties: { ring: ringType },
  };
}

// Range ring — shown for the selected reference track or airport.
// Ring size for an airport is determined by the largest active radar for that airport.
export function buildRangeRing() {
  const features = [];

  // Reference range ring (CRC/AWACS style)
  if (selectedRef) {
    const ref = tracks.get(selectedRef) || latestFromServer.get(selectedRef);
    if (ref) features.push(_makeRing(ref.lat, ref.lon, CRC_RANGE_M, 'range'));
  }

  // Airport range ring — pick size from largest active radar for this airport
  if (selectedApt) {
    const active = getActiveRadars();
    const hasApp = active.some(r => r.id === `app:${selectedApt.name}`);
    const hasApt = active.some(r => r.id === `apt:${selectedApt.name}`);
    if (hasApp) {
      features.push(_makeRing(selectedApt.lat, selectedApt.lon, 80 * NM_M, 'range'));
    } else if (hasApt) {
      features.push(_makeRing(selectedApt.lat, selectedApt.lon, 20 * NM_M, 'range'));
      features.push(_makeRing(selectedApt.lat, selectedApt.lon,  2 * NM_M, 'ground'));
    } else {
      // Airport selected but no radar active: show small reference ring
      features.push(_makeRing(selectedApt.lat, selectedApt.lon, 20 * NM_M, 'range'));
    }
  }

  return { type: 'FeatureCollection', features };
}

// Small ring around the reference track's icon and around the selected strip's contact. An ATC contact's ring goes where
// its symbol is drawn (a coasting one moves on, atc-scope.js).
export function buildRefDot() {
  const ids = new Set([selectedRef, selectedTrack()].filter(id => tracks.has(id)));
  return {
    type: 'FeatureCollection',
    features: [...ids].map((id) => {
      const t = tracks.get(id);
      const at = _isAtc(t) ? _atcDisplayFor(id, t) : t;
      return { type: 'Feature', geometry: { type: 'Point', coordinates: [at.lon, at.lat] }, properties: {} };
    }),
  };
}

export function buildAirports() {
  if (!missionData || !missionData.airports) return { type: 'FeatureCollection', features: [] };
  return {
    type: 'FeatureCollection',
    features: missionData.airports
      .filter(a => a.lat && a.lon)
      .map(a => ({
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [a.lon, a.lat] },
        properties: { label: a.icao || a.name },
      })),
  };
}

export function buildBullseye() {
  const features = [];
  const be = getBullseye();
  if (!be.blue && !be.red) return { type: 'FeatureCollection', features };
  if (be.blue && be.blue.lat && be.blue.lon) {
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [be.blue.lon, be.blue.lat] }, properties: { coalition: 'blue' } });
  }
  if (be.red && be.red.lat && be.red.lon) {
    features.push({ type: 'Feature', geometry: { type: 'Point', coordinates: [be.red.lon, be.red.lat] }, properties: { coalition: 'red' } });
  }
  return { type: 'FeatureCollection', features };
}

// ── Radar debug overlay ────────────────────────────────────────────────────
// Draws a sweep beam for each active radar when debug mode is on.
// 360° radars: single rotating line.
// Nose radars: animated beam + faint cone edges as reference.
export function buildRadarDebug(radars) {
  if (!settings.radarDebug || !radars) return { type: 'FeatureCollection', features: [] };
  const features = [];
  const now = Date.now();

  for (const radar of radars) {
    const isApt = radar.id.startsWith('apt:');
    const isApp = radar.id.startsWith('app:');
    const color = isApt ? '#aa8833' : isApp ? '#3388aa' : '#33aa55';

    if (radar.angleFromNose === 360) {
      // Rotating beam: single line in the current sweep direction. The phase
      // is the server's own (`sweepStart` in the coverage message), so the
      // drawn beam is where the beam that reveals contacts actually is — it
      // never was when every client minted its own phase.
      if (!Number.isFinite(radar.sweepStart)) continue;
      const angle = ((now - radar.sweepStart) % radar.sweepMs) / radar.sweepMs * 360;
      const visibleM = losVisibleRangeM(radar, angle, radar.rangeM);
      const [vLat, vLon] = projectPos(radar.lat, radar.lon, angle, visibleM);
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[radar.lon, radar.lat], [vLon, vLat]] },
        properties: { color, opacity: 0.75 },
      });
      if (visibleM < radar.rangeM - 1) {
        // Faint continuation showing where the beam would nominally reach
        // if terrain weren't blocking it — makes the amount of masking legible.
        const [endLat, endLon] = projectPos(radar.lat, radar.lon, angle, radar.rangeM);
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[vLon, vLat], [endLon, endLat]] },
          properties: { color, opacity: 0.15 },
        });
      }
    } else {
      // Nose radar: animated sweep beam + faint static cone edges
      if (!Number.isFinite(radar.sweepStart)) continue;
      const halfAngle = radar.angleFromNose / 2;
      const cycleMs   = radar.sweepMs * 2;
      const phase     = ((now - radar.sweepStart) % cycleMs) / cycleMs;
      const tNorm     = phase < 0.5 ? phase * 2 : (1 - phase) * 2;
      const beamAngle = (radar.heading - halfAngle + tNorm * radar.angleFromNose + 360) % 360;

      // Current beam line (bright)
      const beamVisibleM = losVisibleRangeM(radar, beamAngle, radar.rangeM);
      const [bLat, bLon] = projectPos(radar.lat, radar.lon, beamAngle, beamVisibleM);
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[radar.lon, radar.lat], [bLon, bLat]] },
        properties: { color, opacity: 0.75 },
      });
      if (beamVisibleM < radar.rangeM - 1) {
        const [endLat, endLon] = projectPos(radar.lat, radar.lon, beamAngle, radar.rangeM);
        features.push({
          type: 'Feature',
          geometry: { type: 'LineString', coordinates: [[bLon, bLat], [endLon, endLat]] },
          properties: { color, opacity: 0.15 },
        });
      }

      // Left and right cone edge lines (faint reference)
      const [l1, o1] = projectPos(radar.lat, radar.lon, (radar.heading - halfAngle + 360) % 360, radar.rangeM);
      const [l2, o2] = projectPos(radar.lat, radar.lon, (radar.heading + halfAngle) % 360, radar.rangeM);
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[radar.lon, radar.lat], [o1, l1]] },
        properties: { color, opacity: 0.25 },
      });
      features.push({
        type: 'Feature',
        geometry: { type: 'LineString', coordinates: [[radar.lon, radar.lat], [o2, l2]] },
        properties: { color, opacity: 0.25 },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

// Datalink lock lines: a dashed line from a datalink participant to the
// contact its radar is locked on (crc-sync's docs/adr/0059). crc-sync only
// sends a lock whose target is already in this controller's picture, so both
// ends are always contacts on the scope.
function buildDatalinkLines() {
  const features = [];
  if (settings.showDatalinkLocks === false) return { type: 'FeatureCollection', features };

  const color = settings.colFriendly || '#4488cc';
  for (const [, t] of tracks) {
    const lock = t.dl && t.dl.lock;
    if (!lock) continue;
    const target = tracks.get(String(lock));
    if (!target) continue;
    features.push({
      type: 'Feature',
      geometry: { type: 'LineString', coordinates: [[t.lon, t.lat], [target.lon, target.lat]] },
      properties: { color },
    });
  }
  return { type: 'FeatureCollection', features };
}

let _mapRafId = null;

export function applyScale() {
  for (const { map } of readyViews()) _scaleMap(map, getScale());
  updateMap();
}

function _scaleMap(map, s) {
  map.setLayoutProperty('unit-squares',      'icon-size',     s);
  map.setLayoutProperty('unit-emerg-square', 'icon-size',     s);
  map.setLayoutProperty('unit-labels',       'text-size',     getTextSizePx());
  map.setLayoutProperty('navpt-labels',      'text-size',     9 * s);
  for (const id of PUBLISHED_NAME_LAYERS) map.setLayoutProperty(id, 'text-size', 9 * s);
  map.setPaintProperty('trail-dots',         'circle-radius', 1.5 * s);
  map.setPaintProperty('leader-lines',       'line-width',    0.75 * s);
  map.setPaintProperty('ppl-lines',          'line-width',    s);
}

export function updateMap() {
  if (_mapRafId !== null) return;
  _mapRafId = requestAnimationFrame(() => {
    _mapRafId = null;
    _doUpdateMap();
  });
}

function _doUpdateMap() {
  const views = readyViews();
  if (!views.length) return;
  setSourceData('range-ring', buildRangeRing());
  setSourceData('ref-dot', buildRefDot());
  setSourceData('conflictAlert', buildConflictAlertOverlay());
  setSourceData('bullseye', buildBullseye());
  setSourceData('approach-vec', buildApproachVector());
  setSourceData('datalink-locks', buildDatalinkLines());
  if (!settings.radarDebug) setSourceData('radar-debug', { type: 'FeatureCollection', features: [] });
  views.forEach(updateGroundLook);
  const targets = new Map(); // maps of one type with the same switches draw the same targets
  for (const view of views) {
    const look = lookOf(view);
    const key = JSON.stringify([look.type, look.field, look.facility, look.show.low, look.show.high, look.show.history, look.show.vector]);
    if (!targets.has(key)) targets.set(key, { trails: buildTrails(look), ppl: buildPPL(look), units: buildDots(look) });
    for (const [source, data] of Object.entries(targets.get(key))) view.map.getSource(source).setData(data);
    drawLabels(view);
    view.map.getSource('filed-route').setData(buildRoutes(look));
    view.map.getSource('ext-centerline').setData(buildExtendedCenterline(view.map.getZoom()));
    updateZoomLimits(view);
  }
  markEfspChanged('scope'); // the topbar, the radar badge and the track panel follow (efsp-change-bus.js)
}

/** The routes this map was asked for, and the one a fix is being picked from: from each aircraft over what is left of its way. */
function buildRoutes(view) {
  for (const id of view.routes) if (!tracks.has(id)) view.routes.delete(id);
  const picking = view.label.at === 'MENU' && view.label.field === 'direct' ? [view.label.id] : [];
  const features = [...new Set([...view.routes, ...picking])].filter(id => tracks.has(id)).flatMap(id => {
    const t = tracks.get(id);
    return routeFeatures(t, routeAheadOf(id), _isAtc(t) ? _atcDisplayFor(id, t, view).view.color : trackColor(t));
  });
  return { type: 'FeatureCollection', features };
}

/** What stands at a distance in pixels from its target, so differs with the zoom. The labels first: they fill the view's labelOffsets. */
function drawLabels(view) {
  const look = lookOf(view);
  const at = view.label.id === null ? null : tracks.get(view.label.id);
  if (!at || _isFilteredOut(look, view.label.id, at)) view.label = step(view.label, 'gone');
  view.map.getSource('labels').setData(buildLabels(look));
  view.openLabel = look.openLabel;
  view.map.getSource('leaders').setData(buildLeaders(look));
}

/** On a radar or Ground map a label keeps its distance in pixels while the map zooms by `levels`; on the tactical map its place on the ground. */
export function keepLabelDistance(view, levels) {
  if (isTacticalType(view.type) || !levels) return;
  for (const [id, [dLat, dLon]] of view.labelOffsets) view.labelOffsets.set(id, [dLat / 2 ** levels, dLon / 2 ** levels]);
  drawLabels(view);
}

// ESM-1 (S-ESM1b): the unit tests replaced the global updateMap to count calls; this is that seam.
export function _setUpdateMapForTest(fn) { updateMap = fn; }

// The scope follows a snapshot, an alert change, the flights, the selected strip and a direct 'map' request.
onEfspChanged(['snapshot', 'alerts', 'flights', 'selection', 'map'], () => updateMap());
