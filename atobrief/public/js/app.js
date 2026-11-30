// ═══════════════════════════════════════════════════════════
// app.js — State, routing, shared utilities
// ═══════════════════════════════════════════════════════════

'use strict';

// ── State ────────────────────────────────────────────────────
const STATE = {
  pkg:          null,   // loaded package object {ato, aco, spins, comms}
  selectedIdx:  -1,
  currentTab:   'ato',
  theme:        'pro',
  display: {
    timeMode:  'Z',   // 'Z' = Zulu, 'L' = local (uses ato.local_offset_hours)
    coordMode: 'dm',  // 'dm' = decimal minutes, 'dms' = deg/min/sec, 'mgrs'
  },
  // ── Centralised map UI state ─────────────────────────────
  // Preserved across tab switches and editor saves so the map view
  // is not reset every time the package is re-rendered.
  mapUI: {
    tx: 0, ty: 0, sc: 1,   // pan/zoom (content-group transform)
    highlighted:  null,     // route filter: null=all, '__none__'=none, key=solo
    engVisible:   true,     // engagement-zone overlay visibility
    airVisible:   true,     // airspace overlay visibility
    measureMode:  'off',    // 'off' | 'waitA' | 'waitB' | 'fixed'
    mapMode:      'chart',  // 'chart' | 'tactical' | 'elevation' | 'satellite'
    hiddenLegend: {},       // per-legend-item visibility (key → true if hidden)
    smartDeclutter: false,  // zoom-level-based auto-declutter
  },
};

// ── Shared helpers ───────────────────────────────────────────
function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls)  e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

// Build a DOM element from a tagged template literal.
// Lets you write declarative HTML trees instead of el()+appendChild() chains:
//
//   const card = html`
//     <div class="mission-card">
//       <div class="card-callsign">${m.callsign}</div>
//     </div>`;
//
// Returns the first element child of the parsed template.
// Values are coerced to strings; no sanitisation is applied.
function html(strings, ...values) {
  const raw = strings.reduce((acc, str, i) => acc + str + (values[i] ?? ''), '');
  const t = document.createElement('template');
  t.innerHTML = raw.trim();
  return t.content.firstElementChild;
}

function toMins(v) {
  if (!v) return null;
  const s = String(v).replace(/[ZL]/i, '').padStart(4, '0');
  return parseInt(s.slice(0, 2)) * 60 + parseInt(s.slice(2, 4));
}

// Wrap a minute value into the 0–1439 range (24-hour clock).
function wrapMins(m) { return ((m % 1440) + 1440) % 1440; }
// current display time mode. In 'Z' mode returns '2040Z'; in 'L' mode adds
// the ATO's local_offset_hours and returns e.g. '0040L'.
function fmtTime(v) {
  if (!v) return '—';
  const mins = toMins(v);
  if (mins === null) return String(v);
  if (STATE.display.timeMode === 'L') {
    const off = (STATE.pkg?.ato?.local_offset_hours || 0) * 60;
    const lm  = wrapMins(mins + off);
    return String(Math.floor(lm / 60)).padStart(2, '0') +
           String(lm % 60).padStart(2, '0') + 'L';
  }
  return String(v).replace(/[ZL]/i, '').padStart(4, '0') + 'Z';
}

// ── Coordinate parsing ────────────────────────────────────────
// Shared source for the NATO coord pattern (DM / DMS, N/S…E/W prefix).
// Used both by parseCoord() and reformatCoordsInText() so they stay in sync.
const COORD_RE_SRC = String.raw`([NS])\s*(\d+)[°d][^\d]*(\d+(?:\.\d+)?)['\s]*(?:(\d+(?:\.\d+)?)["″\s]*)?\s*([EW])\s*(\d+)[°d][^\d]*(\d+(?:\.\d+)?)['\s]*(?:(\d+(?:\.\d+)?)["″]?)?`;

// Accepts DMS / DM / decimal-degree strings in any of the usual
// military notations (deg / °d / deg keyword).  Returns {lat, lon}
// or null when the string cannot be parsed.
function parseCoord(str) {
  if (!str) return null;
  const m = String(str).match(new RegExp(COORD_RE_SRC, 'i'));
  if (!m) return null;
  const lat = (m[1].toUpperCase() === 'N' ? 1 : -1) * (+m[2] + +m[3] / 60 + +(m[4] || 0) / 3600);
  const lon = (m[5].toUpperCase() === 'E' ? 1 : -1) * (+m[6] + +m[7] / 60 + +(m[8] || 0) / 3600);
  return (isNaN(lat) || isNaN(lon)) ? null : { lat, lon };
}

// ── Coordinate formatters ─────────────────────────────────────
// Decimal minutes: N26°51.319' E056°21.616'
function fmtCoordDM(lat, lon) {
  function fmt(d, pos, neg) {
    const sign = d >= 0;
    const ab = Math.abs(d);
    const deg = Math.floor(ab);
    const min = (ab - deg) * 60;
    return `${sign ? pos : neg}${String(deg).padStart(2, '0')}°${min.toFixed(3).padStart(6, '0')}'`;
  }
  return `${fmt(lat, 'N', 'S')} ${fmt(lon, 'E', 'W')}`;
}

// Degrees-minutes-seconds: N26°51'19.1" E056°21'36.9"
function fmtCoordDMS(lat, lon) {
  function fmt(d, pos, neg) {
    const sign = d >= 0;
    const ab = Math.abs(d);
    const deg = Math.floor(ab);
    const mf  = (ab - deg) * 60;
    const min = Math.floor(mf);
    const sec = ((mf - min) * 60).toFixed(1);
    return `${sign ? pos : neg}${String(deg).padStart(2, '0')}°${String(min).padStart(2, '0')}'${String(sec).padStart(4, '0')}"`;
  }
  return `${fmt(lat, 'N', 'S')} ${fmt(lon, 'E', 'W')}`;
}

// MGRS (WGS-84) using the standard NATO formula.
// Covers 80°S – 84°N; falls back to DM for polar regions.
function latLonToMGRS(lat, lon) {
  if (lat < -80 || lat > 84) return fmtCoordDM(lat, lon);

  // WGS-84 ellipsoid parameters
  const WGS84_SEMI_MAJOR = 6378137;          // semi-major axis (m)
  const WGS84_ECC_SQ     = 0.00669437999014; // eccentricity squared (e²)
  const UTM_SCALE        = 0.9996;           // UTM central meridian scale factor

  // UTM zone with Norway / Svalbard exceptions
  let zoneNum = Math.floor((lon + 180) / 6) + 1;
  if (lat >= 56 && lat < 64 && lon >= 3  && lon < 12) zoneNum = 32;
  if (lat >= 72 && lat < 84) {
    if      (lon >=  0 && lon <  9) zoneNum = 31;
    else if (lon >=  9 && lon < 21) zoneNum = 33;
    else if (lon >= 21 && lon < 33) zoneNum = 35;
    else if (lon >= 33 && lon < 42) zoneNum = 37;
  }

  const latR  = lat * Math.PI / 180;
  const lonR  = lon * Math.PI / 180;
  const lon0R = ((zoneNum - 1) * 6 - 180 + 3) * Math.PI / 180;

  const e2 = WGS84_ECC_SQ;
  const e4 = e2 * e2, e6 = e4 * e2;
  const N  = WGS84_SEMI_MAJOR / Math.sqrt(1 - e2 * Math.sin(latR) ** 2);
  const t  = Math.tan(latR);
  const c  = (e2 / (1 - e2)) * Math.cos(latR) ** 2;
  const ag = Math.cos(latR) * (lonR - lon0R);

  const M = WGS84_SEMI_MAJOR * (
    (1 - e2 / 4 - 3 * e4 / 64 - 5 * e6 / 256)  * latR
    - (3 * e2 / 8 + 3 * e4 / 32 + 45 * e6 / 1024) * Math.sin(2 * latR)
    + (15 * e4 / 256 + 45 * e6 / 1024)             * Math.sin(4 * latR)
    - (35 * e6 / 3072)                              * Math.sin(6 * latR)
  );

  const easting = UTM_SCALE * N * (
    ag
    + (1 - t * t + c) * ag ** 3 / 6
    + (5 - 18 * t * t + t ** 4 + 72 * c - 58 * e2 / (1 - e2)) * ag ** 5 / 120
  ) + 500000;

  let northing = UTM_SCALE * (M + N * Math.tan(latR) * (
    ag ** 2 / 2
    + (5 - t * t + 9 * c + 4 * c * c)                                        * ag ** 4 / 24
    + (61 - 58 * t * t + t ** 4 + 600 * c - 330 * e2 / (1 - e2))            * ag ** 6 / 720
  ));
  if (lat < 0) northing += 10000000;

  // MGRS band letter (C–X, no I or O)
  const BANDS = 'CDEFGHJKLMNPQRSTUVWX';
  const band = BANDS[Math.min(Math.floor((lat + 80) / 8), 19)];

  // 100 km column letter (A-H / J-R / S-Z cycling by zone mod 3)
  const COL_SETS = ['ABCDEFGH', 'JKLMNPQR', 'STUVWXYZ'];
  const colIdx   = Math.floor(easting / 100000) - 1;   // 0–7
  const colLetter = (COL_SETS[(zoneNum - 1) % 3] || '')[colIdx] || '?';

  // 100 km row letter (A–V no I/O, cycling; even zones start at F)
  const ROW_LETTERS = 'ABCDEFGHJKLMNPQRSTUV'; // 20 letters
  const rowOffset   = zoneNum % 2 === 0 ? 5 : 0;
  const rowIdx      = (Math.floor(northing / 100000) % 20 + rowOffset + 20) % 20;
  const rowLetter   = ROW_LETTERS[rowIdx];

  const e5 = String(Math.floor(easting  % 100000)).padStart(5, '0');
  const n5 = String(Math.floor(northing % 100000)).padStart(5, '0');

  return `${zoneNum}${band} ${colLetter}${rowLetter} ${e5} ${n5}`;
}

// Dispatch to the formatter selected by STATE.display.coordMode.
// Called from map-ui.js (popup coords) and view-ato.js (bullseye / aim points).
function fmtCoord(lat, lon) {
  if (STATE.display.coordMode === 'dms')  return fmtCoordDMS(lat, lon);
  if (STATE.display.coordMode === 'mgrs') return latLonToMGRS(lat, lon);
  return fmtCoordDM(lat, lon);
}

// Scan a free-text string for embedded coordinate patterns and reformat
// each one according to the current coord display mode.  Non-coord text
// is returned unchanged.  Used by ACO geometry strings and SPINS entries
// so that changing the coord mode updates those views too.
function reformatCoordsInText(text) {
  if (!text) return text;
  const re = new RegExp(COORD_RE_SRC, 'gi');
  return String(text).replace(re, match => {
    // Preserve any trailing whitespace consumed by ['\s]* in the regex
    const trimmed  = match.trimEnd();
    const trailing = match.slice(trimmed.length);
    const p = parseCoord(trimmed);
    return p ? fmtCoord(p.lat, p.lon) + trailing : match;
  });
}

// Convert a time value that is natively in local time to Zulu,
// so fmtTime() (which assumes Zulu input) can process it correctly.
function localToZuluTime(v) {
  const mins = toMins(v);
  if (mins == null) return v;
  const off = (STATE.pkg?.ato?.local_offset_hours || 0) * 60;
  const zuluMins = wrapMins(mins - off);
  return String(Math.floor(zuluMins / 60)).padStart(2, '0') +
         String(zuluMins % 60).padStart(2, '0');
}

const KNOWN_TYPES = [
  'CAP', 'BAI', 'CAS', 'SEAD', 'STRIKE', 'REFUELING',
  'OCA', 'DCA', 'DEAD', 'AI', 'ESCORT', 'FAC(A)',
  'RECCE', 'ANTISHIP', 'INTERCEPT', 'FERRY', 'TRANSPORT',
];
function typeKey(t) {
  return KNOWN_TYPES.includes((t || '').toUpperCase()) ? t.toUpperCase() : 'OTHER';
}

const TYPE_COLORS_PRO = {
  CAP: '#1a5c2e', BAI: '#7c3500', CAS: '#003d6b',
  SEAD: '#4a1a6b', STRIKE: '#6b0f1a', REFUELING: '#005a5a',
  OCA: '#2e5c1a', DCA: '#1a5c4a', DEAD: '#5c1a4a',
  AI: '#6b3d00', ESCORT: '#1a3d6b', 'FAC(A)': '#3d1a6b',
  RECCE: '#4a4a00', ANTISHIP: '#003d4a', INTERCEPT: '#4a1a1a',
  FERRY: '#3d3d3d', TRANSPORT: '#2e2e4a',
  OTHER: '#3d3400',
};
const TYPE_COLORS_MFD = {
  CAP: '#39ff7a', BAI: '#ff8c00', CAS: '#4fc3f7',
  SEAD: '#c084fc', STRIKE: '#ff4444', REFUELING: '#00e5e5',
  OCA: '#7aff39', DCA: '#39ffaa', DEAD: '#ff39aa',
  AI: '#ffaa39', ESCORT: '#3975ff', 'FAC(A)': '#aa39ff',
  RECCE: '#e5e500', ANTISHIP: '#00aaaa', INTERCEPT: '#ff7575',
  FERRY: '#aaaaaa', TRANSPORT: '#7575aa',
  OTHER: '#ffb020',
};
function typeColor(t) {
  return (STATE.theme === 'movie' ? TYPE_COLORS_MFD : TYPE_COLORS_PRO)[typeKey(t)];
}

// ── Theme ────────────────────────────────────────────────────
function setTheme(t) {
  STATE.theme = t;
  const root = document.documentElement;
  if (t === 'movie') {
    root.classList.add('movie');
  } else {
    root.classList.remove('movie');
  }
  document.querySelectorAll('[data-theme]').forEach(b => {
    b.classList.toggle('active', b.dataset.theme === t);
  });
  // Re-render views that use theme-dependent colors
  if (STATE.pkg) {
    if (STATE.pkg.ato) {
      renderATO(STATE.pkg.ato);
      renderMAP(STATE.pkg.ato);
    }
  }
}

// ── Display mode: time (Z / L) ────────────────────────────────
function setTimeMode(m) {
  STATE.display.timeMode = m;
  document.querySelectorAll('[data-time]').forEach(b => {
    b.classList.toggle('active', b.dataset.time === m);
  });
  if (STATE.pkg?.ato) {
    renderHeader(STATE.pkg.ato);
    renderATO(STATE.pkg.ato);
  }
  if (STATE.pkg?.aco)     renderACO(STATE.pkg.aco);
  if (STATE.pkg?.spins)   renderSPINS(STATE.pkg.spins);
  if (STATE.pkg?.weather) renderWEATHER(STATE.pkg.weather);
  mapRefreshPopup(); // refresh open map popup with new time format
}

// ── Display mode: coordinates (dm / dms / mgrs) ───────────────
function setCoordMode(m) {
  STATE.display.coordMode = m;
  document.querySelectorAll('[data-coord]').forEach(b => {
    b.classList.toggle('active', b.dataset.coord === m);
  });
  if (STATE.pkg?.ato)   renderATO(STATE.pkg.ato);
  if (STATE.pkg?.aco)   renderACO(STATE.pkg.aco);
  if (STATE.pkg?.spins) renderSPINS(STATE.pkg.spins);
  mapRefreshPopup(); // refresh open map popup with new coord format
}

// ── Tab routing ───────────────────────────────────────────────
function showTab(name) {
  // If coord pick is active and user navigates away from map, cancel pick
  // and restore the editor overlay
  if (typeof EDITOR !== 'undefined' && typeof EDITOR._coordPickCb === 'function' &&
      name !== 'map' && STATE.currentTab === 'map') {
    EDITOR._coordPickCb = null;
    var overlay = document.getElementById('editorOverlay');
    if (overlay) overlay.style.display = 'flex';
  }

  STATE.currentTab = name;
  document.querySelectorAll('.tab-btn').forEach(b => {
    b.classList.toggle('active', b.dataset.tab === name);
  });
  document.querySelectorAll('.view').forEach(v => {
    v.classList.toggle('active', v.id === 'view-' + name);
  });
}

// ── Reference tables (the SOT's, served at /refdata/v1) ───────
// A package is decoded only once the SAM and weapon tables have loaded
// (or failed: then rings are not drawn and weapons show "Unknown").
let _refdataSettled = false;
let _settleRefdata;
const _refdataReady = new Promise(resolve => {
  _settleRefdata = () => { _refdataSettled = true; resolve(); };
});

/** window.SAM_DB = { [shortName]: { range_nm, max_alt_ft } } from /refdata/v1/sam-systems.json (the SOT's SAM units). */
function loadSamTable() {
  return fetch('refdata/v1/sam-systems.json')
    .then(function (r) {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    })
    .then(function (data) {
      const db = {};
      data.systems.forEach(function (s) {
        db[s.shortName] = { range_nm: s.rangeNm, max_alt_ft: s.maxAltFt };
      });
      window.SAM_DB = db;
    })
    .catch(function (err) {
      console.error('Failed to load refdata/v1/sam-systems.json:', err);
      window.SAM_DB = {};
      showToast('SAM table unavailable: threat rings are not drawn', 'error');
    });
}

// ── Package loading ───────────────────────────────────────────
function loadPackage(yamlText) {
  // Not window.loadPackage: session.js may wrap that to broadcast, and the
  // wrapper has already run for this load.
  if (!_refdataSettled) _refdataReady.then(() => _decodePackageText(yamlText));
  else _decodePackageText(yamlText);
}

function _decodePackageText(yamlText) {
  let data;
  try {
    data = jsyaml.load(yamlText);
  } catch (e) {
    showToast('YAML ERROR — ' + e.message, 'error');
    return;
  }
  loadPackage_obj(data);
}

function loadPackage_obj(data) {
  // Accept a full package {ato, aco, spins, comms} — any subset is fine
  const pkg = {};
  if (data.ato)     pkg.ato     = data.ato;
  if (data.aco)     pkg.aco     = data.aco;
  if (data.spins)   pkg.spins   = data.spins;
  if (data.comms)   pkg.comms   = data.comms;
  if (data.weather) pkg.weather = data.weather;

  // Preserve top-level metadata
  if (data.schema_version) pkg.schema_version = data.schema_version;
  if (data.header)         pkg.header         = data.header;
  if (data.registry)       pkg.registry       = data.registry;

  // ── Normalize array-format tanker registry to dict keyed by callsign ──
  // The miztoyaml tool emits tankers as a list; _registryOptions() and
  // the editor dropdown expect an object keyed by id so that selected
  // values match the tankerMap lookup in the resolution step below.
  if (pkg.registry?.tankers && Array.isArray(pkg.registry.tankers)) {
    const dict = {};
    pkg.registry.tankers.forEach(t => {
      const key = t.id || t.callsign;
      if (key) dict[key] = t;
    });
    pkg.registry.tankers = dict;
  }

  if (!pkg.ato && !pkg.aco && !pkg.spins && !pkg.comms && !pkg.weather) {
    showToast('UNRECOGNISED FILE — expected keys: ato, aco, spins, comms, weather', 'error');
    return;
  }

  STATE.pkg = pkg;

  // ── Propagate header fields to sections that lack them ───
  // header uses ato_date (YYYY-MM-DD); sections expect ato_day for display
  if (pkg.header) {
    const h = pkg.header;
    ['ato', 'aco', 'spins', 'comms', 'weather'].forEach(key => {
      if (!pkg[key]) return;
      if (!pkg[key].operation && h.operation) pkg[key].operation = h.operation;
      if (!pkg[key].ato_day   && h.ato_date)  pkg[key].ato_day   = h.ato_date;
    });
    if (pkg.ato && !pkg.ato.classification && h.classification)
      pkg.ato.classification = h.classification;
    if (pkg.aco && !pkg.aco.classification && h.classification)
      pkg.aco.classification = h.classification;
    if (pkg.spins && !pkg.spins.classification && h.classification)
      pkg.spins.classification = h.classification;
    if (pkg.comms && !pkg.comms.classification && h.classification)
      pkg.comms.classification = h.classification;
  }

  // ── Resolve registry targets into ato.targets ───────────
  if (pkg.registry?.targets && pkg.ato) {
    // Always rebuild from registry so edits are reflected
    const samDb = window.SAM_DB || {};
    pkg.ato.targets = [];
    Object.entries(pkg.registry.targets).forEach(([id, t]) => {
      const entry = { id, ...t };
      // Resolve engagement ring data from SAM database using the type key
      const samData = samDb[entry.type];
      if (samData) {
        entry._engagement_range_nm = samData.range_nm;
        entry._max_alt_ft          = samData.max_alt_ft;
      }
      pkg.ato.targets.push(entry);
    });
  }

  // ── Propagate registry.bullseye and steerpoints onto ato ──
  // Gives map-data.js and view code easy access via the ato object.
  if (pkg.registry && pkg.ato) {
    // The registry editor's only bullseye affordance saves it as a
    // reference_points entry with type 'bullseye', not registry.bullseye
    // directly — fall back to that so it still gets drawn.
    const refBullseye = Array.isArray(pkg.registry.reference_points)
      ? pkg.registry.reference_points.find(p => p.type === 'bullseye')
      : null;
    if (pkg.registry.bullseye)    pkg.ato._bullseye    = pkg.registry.bullseye;
    else if (refBullseye)         pkg.ato._bullseye    = refBullseye;
    if (pkg.registry.steerpoints) pkg.ato._steerpoints = pkg.registry.steerpoints;
  }

  // ── Normalize ingame start time (always Zulu in v2.0) ────────
  if (pkg.ato?.ingame_start_time && !pkg.ato.ingame_start_local) {
    pkg.ato.ingame_start_local = pkg.ato.ingame_start_time;
    pkg.ato._ingame_is_zulu = true;
  }

  // ── Resolve tanker references in mission refuel list (v2.0: array) ─
  if (pkg.ato?.missions && pkg.registry) {
    const tankerDict = pkg.registry.tankers || {};
    const tankerMap  = {};
    Object.entries(tankerDict).forEach(([k, t]) => {
      tankerMap[k] = t;
      if (t.callsign) tankerMap[t.callsign] = t;
    });

    pkg.ato.missions.forEach(m => {
      if (Array.isArray(m.refuel)) {
        m.refuel.forEach(ref => {
          const t = ref.tanker_id ? tankerMap[ref.tanker_id] : null;
          if (t) {
            if (!ref._tanker_callsign) ref._tanker_callsign = t.callsign;
            // Derive altitude display from altitude_ft (e.g. FL190)
            if (!ref._altitude && t.altitude_ft) {
              ref._altitude = 'FL' + String(Math.round(t.altitude_ft / 100)).padStart(3, '0');
            }
          }
        });
      }
    });
  }

  // Normalize: target (singular) → targets (list) for backward compatibility
  (pkg.ato?.missions || []).forEach(m => {
    if (m.target && !m.targets) {
      m.targets = [m.target];
      delete m.target;
    } else if (!m.targets) {
      m.targets = [];
    }
  });

  // Resolve target references in aim_points
  if (pkg.ato?.targets && pkg.ato?.missions) {
    const tgtMap = {};
    pkg.ato.targets.forEach(t => { if (t.id) tgtMap[t.id] = t; });

    pkg.ato.missions.forEach(m => {
      (m.targets || []).forEach(target => {
        // Resolve target_id: pull aim_points from the referenced registry target
        if (target.target_id && tgtMap[target.target_id]) {
          const ref = tgtMap[target.target_id];
          if (!target.aim_points && ref.aim_points) {
            // No explicit aim_points — pull all from the target
            target.aim_points = ref.aim_points.map(ap => ({
              coords: ap.coords, name: ap.name || ap.id, elevation: ap.elevation,
              _resolved_target: ref,
            }));
          } else if (target.aim_points && ref.aim_points) {
            // Explicit aim_points — resolve aim_point_id references
            const apMap = {};
            ref.aim_points.forEach(ap => { if (ap.id) apMap[ap.id] = ap; });
            target.aim_points = target.aim_points.map(ap => {
              if (ap.aim_point_id && apMap[ap.aim_point_id]) {
                const resolved = apMap[ap.aim_point_id];
                return {
                  coords: ap.coords || resolved.coords,
                  name: ap.name || resolved.name || resolved.id,
                  elevation: ap.elevation || resolved.elevation,
                  _resolved_target: ref,
                  _aim_point_id: ap.aim_point_id, // preserve for map dedup
                };
              }
              return ap;
            });
          }
        }

        // Resolve legacy target_ref in individual aim_points
        (target.aim_points || []).forEach((ap, i, arr) => {
          if (typeof ap === 'object' && ap.target_ref && tgtMap[ap.target_ref]) {
            const ref = tgtMap[ap.target_ref];
            if (!ap.coords)    ap.coords    = ref.coords;
            if (!ap.elevation) ap.elevation = ref.elevation;
            if (!ap.name)      ap.name      = ref.name || ref.id;
            ap._resolved_target = ref;  // full target metadata for the UI
            arr[i] = ap;
          }
        });

        // Populate _name from registry target for display (v2.0)
        if (target.target_id && !target._name) {
          const reg = tgtMap[target.target_id];
          if (reg) target._name = reg.name || reg.id || target.target_id;
        }
      });
    });
  }

  // ── Derive mission timing from steerpoints ────────────────
  // ip steerpoint time → _vul_start
  // ep steerpoint time → _vul_end
  // marshal steerpoint time → _marshal_time
  if (pkg.ato?.missions && pkg.registry?.steerpoints) {
    const sspMap = {};
    (pkg.registry.steerpoints || []).forEach(function (s) {
      if (s.id) sspMap[s.id] = s;
    });
    pkg.ato.missions.forEach(function (m) {
      (m.steer_points || []).forEach(function (sp) {
        // Registry ref entry: { id, time? }
        var sspId = sp.id;
        var time  = sp.time;
        if (!sspId || !time) return;
        var ssp = sspMap[sspId];
        if (!ssp) return;
        if (ssp.type === 'ip'      && !m._vul_start)    m._vul_start    = time;
        if (ssp.type === 'ep'      && !m._vul_end)      m._vul_end      = time;
        if (ssp.type === 'marshal' && !m._marshal_time) m._marshal_time = time;
      });
    });
  }

  STATE.selectedIdx = -1;

  // Show main content, hide upload screen
  document.getElementById('upload-screen').style.display = 'none';
  document.getElementById('main-content').style.display  = 'flex';

  // Show export button now that a package is loaded
  const exportBtn = document.getElementById('exportYamlBtn');
  if (exportBtn) exportBtn.style.display = '';

  // Populate compact header (IRL + Ingame in one place only)
  renderHeader(pkg.ato || null);

  // Enable/disable tabs
  ['ato', 'aco', 'spins', 'comms', 'map', 'weather'].forEach(tab => {
    const btn = document.querySelector(`.tab-btn[data-tab="${tab}"]`);
    const available = tab === 'map' ? !!pkg.ato : !!pkg[tab];
    if (btn) btn.disabled = !available;
  });

  // Render whatever we have
  if (pkg.ato)     renderATO(pkg.ato);
  if (pkg.aco)     renderACO(pkg.aco);
  if (pkg.spins)   renderSPINS(pkg.spins);
  if (pkg.comms)   renderCOMMS(pkg.comms);
  if (pkg.weather) renderWEATHER(pkg.weather);
  if (pkg.ato)     renderMAP(pkg.ato); // map uses ATO coordinate data

  // Navigate to first available tab
  const first = ['ato', 'aco', 'spins', 'comms', 'weather'].find(t => pkg[t]);
  if (first) showTab(first);
}

// ── Header population ─────────────────────────────────────────
// Shows high-level package info: operation, ATO day, IRL/Ingame times.
function renderHeader(ato) {
  const meta = document.getElementById('header-meta');
  if (!ato) { meta.innerHTML = ''; return; }

  const op  = ato.operation || STATE.pkg?.header?.operation || null;
  // Note: sections store the date as 'ato_day'; the top-level header stores it
  // as 'ato_date' (per the existing data-model convention in loadPackage_obj).
  const day = ato.ato_day   || STATE.pkg?.header?.ato_date  || null;

  // IRL time is always displayed in Zulu — it's a real-world reference
  const irlTimeRaw = ato.irl_time_zulu ? String(ato.irl_time_zulu).replace(/[ZL]/i, '').padStart(4, '0') + 'Z' : null;
  const irl = [ato.irl_date, irlTimeRaw].filter(Boolean).join(' ') || '—';
  // ingame_start_time (v1.0) is already Zulu; ingame_start_local (legacy) needs conversion
  const ingame = ato._ingame_is_zulu
    ? fmtTime(ato.ingame_start_time)
    : fmtTime(localToZuluTime(ato.ingame_start_local)) || '—';

  const items = [];
  if (op)  items.push(['OP',          op,     '']);
  if (day) items.push(['ATO DAY',     day,    '']);
  items.push(           ['IRL START',  irl,    '']);
  items.push(           ['INGAME',     ingame, 'ingame']);

  meta.innerHTML = '';
  items.forEach(([lbl, val, cls]) => {
    const block = el('div', 'meta-block');
    block.appendChild(el('div', 'meta-label', lbl));
    block.appendChild(el('div', `meta-value${cls ? ' ' + cls : ''}`, val));
    meta.appendChild(block);
  });
}

// ── Package unload ────────────────────────────────────────────
// Resets STATE and the UI back to the upload screen.
// Called before joining a session room so the room package takes over.
function unloadPackage() {
  STATE.pkg         = null;
  STATE.selectedIdx = -1;

  // Reset map UI state so the next render starts fresh
  STATE.mapUI.tx          = 0;
  STATE.mapUI.ty          = 0;
  STATE.mapUI.sc          = 1;
  STATE.mapUI.highlighted = null;
  STATE.mapUI.engVisible  = true;
  STATE.mapUI.airVisible  = true;
  STATE.mapUI.measureMode = 'off';
  STATE.mapUI.mapMode     = 'chart';

  document.getElementById('upload-screen').style.display = '';
  document.getElementById('main-content').style.display  = 'none';

  // Hide export button when no package is loaded
  const exportBtn = document.getElementById('exportYamlBtn');
  if (exportBtn) exportBtn.style.display = 'none';

  renderHeader(null);

  ['ato', 'aco', 'spins', 'comms', 'map', 'weather'].forEach(tab => {
    const btn = document.querySelector(`.tab-btn[data-tab="${tab}"]`);
    if (btn) btn.disabled = true;
  });
}

// ── Toast notification ────────────────────────────────────────
function showToast(msg, type) {
  const t = document.getElementById('toast');
  if (!t) { console.warn(msg); return; }
  t.textContent = msg;
  t.className = 'toast' + (type ? ' toast-' + type : '');
  void t.offsetWidth; // restart transition
  t.classList.add('show');
  clearTimeout(t._timer);
  t._timer = setTimeout(() => t.classList.remove('show'), 3500);
}

// ── File input wiring ─────────────────────────────────────────
document.addEventListener('DOMContentLoaded', () => {
  // ── Load SPINS presets from JSON data file ────────────────
  fetch('js/editor/spins-presets.json')
    .then(function (r) { return r.json(); })
    .then(function (data) { window.SPINS_PRESETS = data; })
    .catch(function (err) {
      console.error('Failed to load spins-presets.json:', err);
      window.SPINS_PRESETS = {};
    });

  // ── Load the shared reference tables (SAM rings, weapon codes) ─
  // loadPackage() waits for both before it decodes a package.
  Promise.all([loadSamTable(), loadWeaponTable()]).then(_settleRefdata);

  const fileInput = document.getElementById('fileInput');
  const dropZone  = document.getElementById('dropZone');

  fileInput.addEventListener('change', function () {
    const f = this.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = e => loadPackage(e.target.result);
    r.readAsText(f);
  });

  // ── Window-wide drag-and-drop ─────────────────────────────
  const dragOverlay = document.getElementById('dragOverlay');
  let _dragDepth = 0;

  window.addEventListener('dragenter', e => {
    if (!e.dataTransfer || !e.dataTransfer.types.includes('Files')) return;
    _dragDepth++;
    dragOverlay.classList.add('active');
  });
  window.addEventListener('dragleave', () => {
    _dragDepth = Math.max(0, _dragDepth - 1);
    if (_dragDepth === 0) dragOverlay.classList.remove('active');
  });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault();
    _dragDepth = 0;
    dragOverlay.classList.remove('active');
    const f = e.dataTransfer?.files[0];
    if (!f) return;
    const r = new FileReader();
    r.onload = ev => loadPackage(ev.target.result);
    r.readAsText(f);
  });

  // ── Keyboard shortcuts: 1–6 switch tabs ──────────────────
  const TAB_KEYS = { '1': 'ato', '2': 'aco', '3': 'spins', '4': 'comms', '5': 'map', '6': 'weather' };
  document.addEventListener('keydown', e => {
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement.tagName)) return;
    const tab = TAB_KEYS[e.key];
    if (!tab || !STATE.pkg) return;
    const btn = document.querySelector(`.tab-btn[data-tab="${tab}"]`);
    if (btn && !btn.disabled) showTab(tab);
  });

  // Re-render ATO timeline on window resize so tick spacing adapts
  let resizeTimer;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      if (STATE.pkg?.ato) renderTimeline(STATE.pkg.ato.missions || []);
    }, 150);
  });
});
