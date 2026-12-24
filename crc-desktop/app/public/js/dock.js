'use strict';
import { initSignOn } from './panels/sign-on/start.js';
import { initSettings } from './panels/settings-panel.js';
import { initRadarPanel, renderPanelControls } from './panels/radar-panel.js';
import { initTrackPanel } from './panels/track-panel.js';
import { createAirportPanel } from './panels/airport/index.js';
import { initFrequencyPanel } from './panels/efsp/frequency-panel.js';
import { initAirspacePanel } from './panels/airspace/airspace-panel.js';
import { initStripsPanel } from './panels/flight/strips-panel.js';
import { createParPanel } from './panels/par/par-panel.js';
import { initRadioPanel } from './radio/radio-panel.js';
import { getActiveRadars } from './picture.js';
import { createDockCopies } from './dock-copies.js';
import { createDockMaps } from './maps/dock-maps.js';
import { createMapPanel } from './maps/map-panel.js';
import { migrateMapPanels } from './maps/saved-maps.js';
import { inMainWindow, PANEL_TITLES, registerDockActions, setDock } from './dock-handle.js';
import { dockPopouts } from './dock-layout-popouts.js';
import { pruneDockLayout } from './dock-layout-prune.js';
import { createDockPopouts } from './dock-popouts.js';
import { everyDocument, focusAcross } from './windows.js';

registerDockActions({ ensureTrackPanel, isDockPanelOpen, toggleDockPanel, isPanelPinned, setPanelPinned,
  openMaps: () => _maps.list(), addMap: (map) => _maps.add(map), closeMap: (id) => _maps.close(id),
  hasRoomForCopy: (id) => COPIES[id]?.hasRoom() ?? null, addPanelCopy: (id) => COPIES[id].add(),
  mapRows: () => _maps.rows(), showMap: (map, on) => _maps.show(map, on) });

// ── Dockview bootstrap ────────────────────────────────────────────────────
// Owns the dockview grid. Every panel is closable. The maps open with the Positions held and in the PANELS panel (maps/dock-maps.js), Track Info by a click on
// a track (ensureTrackPanel), the Panels control by its own topbar button (wirePanelButtons/toggleOrFocusPanel), and the others
// by that control's Panels section (wired in panels/radar-panel.js's initRadarPanel()).
//
// The UMD bundle's global is the literal (hyphenated) string "dockview-core",
// not a valid bare identifier, hence the bracket access below.
const DockviewCore = window['dockview-core'];


const DOCK_LAYOUT_KEY = 'crc-desktop-dock-layout-v2';

let dock = null;

// A window that closes gives its panels back at once. Quitting and a reload close every window too, in any order, and that
// must not be saved as "nothing was popped out": after a window or the page begins to close, the save waits.
let _holdSaveUntil = 0;
const holdSave = (ms) => { _holdSaveUntil = Math.max(_holdSaveUntil, Date.now() + ms); };
const _popouts = createDockPopouts(() => dock, { onClosed: () => holdSave(1500) });

// Every panel component this build can make, by dockview component name. A saved layout naming any other is pruned
// before it is restored (dock-layout-prune.js).
const PANEL_COMPONENTS = {
  map:         (id) => createMapPanel(id),
  track:       () => mountExistingPanel('track-panel', initTrackPanel),
  settings:    () => mountExistingPanel('settings-panel', initSettings),
  airport:     (id) => createAirportPanel(id),
  radars:      () => mountExistingPanel('radars-panel', initRadarPanel),
  radio2:      () => mountExistingPanel('radio-panel', initRadioPanel),
  strips:      () => mountExistingPanel('strips-panel', initStripsPanel),
  airspace:    () => mountExistingPanel('airspace-panel', () => initAirspacePanel(document.getElementById('airspace-panel'))),
  frequencies: () => mountExistingPanel('frequency-panel', initFrequencyPanel),
  par:         (id) => createParPanel(id),
};

export function initDock() {
  const root = document.getElementById('dock-root');

  dock = new DockviewCore.DockviewComponent(root, {
    className: 'dockview-theme-abyss',
    createComponent(options) {
      const make = Object.hasOwn(PANEL_COMPONENTS, options.name) && PANEL_COMPONENTS[options.name];
      if (!make) throw new Error(`[dock] unknown panel component: ${options.name}`);
      return make(options.id);
    },
    createRightHeaderActionComponent: _popouts.headerButton,
  });
  setDock(dock);
  _maps = createDockMaps(dock, {
    sideColumn: () => (inMainWindow(dock.api.getPanel('strips')) ? 'strips' : leftGroupAnchor()),
    onFirst: sizeSides,
  });

  addEventListener('beforeunload', () => holdSave(5000));
  _popouts.restore(loadDockLayout());
  hideStrayLegacyPanels();
  // The radars-panel's own init() (panels/radar-panel.js's initRadarPanel, invoked by
  // mountExistingPanel while fromJSON()/buildDefaultDockLayout() above is
  // still running) renders the Panels checkboxes against whatever sibling
  // panels dockview has constructed *so far* — but fromJSON() walks the
  // saved grid and recreates panels one at a time, so settings/airport/
  // calls/radio frequently don't exist yet at that point and their
  // checkboxes get built unchecked even when the saved layout has them
  // open. Nothing re-renders afterward (onDidLayoutChange isn't wired up
  // until below, and dockview has no onShow-style revisit hook despite
  // radar-panel.js's initRadarPanel returning one — see its comment). Re-rendering
  // once more here, now that the whole restore has settled, fixes that.
  renderPanelControls();
  wirePanelButtons();
  initSignOn(root);

  let saveTimer = null;
  function scheduleSave() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      if (_popouts.isRestoring() || Date.now() < _holdSaveUntil) return; // the 2 s backstop below tries again
      saveDockLayout();
      captureOpenPanelPlacements();
      _popouts.note();
    }, 400);
  }

  dock.api.onDidLayoutChange(() => {
    // Never call addPanel()/removePanel() synchronously from here: it can fire while dockview is still mid-mutation, and a
    // reentrant addPanel() once pegged the renderer in an endless loop.
    hideStrayLegacyPanels();
    // The radars-panel's Panels section (panels/radar-panel.js) mirrors dock state in its
    // own checkboxes/status text, but only re-renders on its own tab
    // becoming active or a click inside it — closing a panel by its own tab
    // (the dockview "x", not that checkbox) previously left the checkbox
    // showing on/OPEN until the Panels tab happened to be revisited. Every
    // layout change is a cheap enough re-render (a handful of DOM rows) to
    // just do unconditionally rather than trying to detect "was it a
    // close".
    renderPanelControls();
    scheduleSave();
  });

  // Backstop: while testing this against a real running instance (devtools
  // protocol, driving actual pointer-event sash drags — a plain synthetic
  // mouse event isn't enough, dockview's sash only listens for real
  // PointerEvents), dock.api.onDidLayoutChange's debounced handler above
  // reliably captured the very first layout change of a session but then
  // repeatedly failed to fire for later ones — including plain resizes,
  // which is exactly the case placement memory most needs. Subscribing a
  // second, independent listener at that point kept receiving events fine,
  // so *something* about long-lived delivery to the original subscriber
  // was unreliable, though isolating the precise cause wasn't possible
  // (the test setup itself had unrelated graphics-stack issues muddying
  // results, so this may be a dockview quirk, a test artifact, or both).
  // Rather than depend on fully understanding that, polling sidesteps it
  // entirely: it doesn't rely on any specific event firing at all. 2s is
  // frequent enough that a panel closed shortly after being resized still
  // has fresh geometry recorded, and cheap enough (a handful of property
  // reads, most of the time finding nothing changed) to just always run.
  setInterval(scheduleSave, 2000);
}

// ── The maps (maps/dock-maps.js) ──────────────────────────────────────────
let _maps = null;
const besideMap = (direction) => _maps.beside(direction);

const FIRST_SIZES = { left: { width: 340 }, strips: { width: 480 }, right: { width: 340 }, bottom: { height: 230 } }; // the first launch
/** Gives each side the size it last had beside a map, so the map gets the rest. */
function sizeSides() {
  for (const [id, side] of Object.entries(PANEL_SIDE)) {
    const panel = dock.api.getPanel(id);
    if (!panel || panel.api.location.type !== 'grid') continue;
    const size = { ...FIRST_SIZES[side], ..._sideSizes[side] };
    panel.group.api.setSize(side === 'bottom' ? { height: size.height } : { width: size.width });
  }
}

// Shared "where should this land" logic for every panel that belongs in the
// left auxiliary cluster (Track Info / Radars / Airport / Squawk C/S):
// rejoin whichever of them is already open, so a panel being (re)added
// tabs alongside its siblings instead of splitting off into its own column
// — which is what happens if you hand dockview a `position` referencing a
// panel that doesn't currently exist (it throws), or no position at all
// (it lands wherever the active group happens to be, sometimes merging
// into completely the wrong group — both reproduced firsthand while
// building this). `excludeId` leaves out the panel currently being placed.
const LEFT_CLUSTER = ['track', 'radars', 'airport', 'airspace', 'frequencies', 'par'];

function leftGroupAnchor(excludeId) {
  return LEFT_CLUSTER.filter(id => id !== excludeId).find(id => inMainWindow(dock.api.getPanel(id)));
}

// Which "side" each closable panel belongs to — see the big comment above
// PANEL_SIDE_SIZES below for why sizing is tracked per side rather than per
// panel. The maps aren't listed: they take the room the others leave.
const PANEL_SIDE = {
  track: 'left', radars: 'left', airport: 'left', airspace: 'left', frequencies: 'left', par: 'left',
  settings: 'right',
  radio2: 'bottom',
  strips: 'strips',   // its own column: its width is never the left cluster's
};

// Track Info's reopen path: clicking a track on the map (showTrackPanel, in
// panels/track-panel.js) calls this to get-or-create the panel before activating it.
function ensureTrackPanel() {
  const existing = dock.api.getPanel('track');
  if (existing) return existing;
  const anchor = leftGroupAnchor('track');
  return dock.addPanel(withRememberedPlacement('track', {
    id: 'track', component: 'track', title: PANEL_TITLES.track,
    position: anchor ? { referencePanel: anchor } : besideMap('left'),
  }, !anchor));
}

// The Radars/Panels control itself — reached only via the topbar button
// (see wirePanelButtons/toggleOrFocusPanel below), not from any
// checkbox. (Internal id/component/DOM-id stay "radars" — only the
// user-facing name changed; renaming those too would touch a lot of
// references for zero user-visible benefit.)
function radarsPanelOptions() {
  const anchor = leftGroupAnchor('radars');
  return withRememberedPlacement('radars', {
    id: 'radars', component: 'radars', title: PANEL_TITLES.radars,
    position: anchor ? { referencePanel: anchor } : besideMap('left'),
  }, !anchor);
}

function wirePanelButtons() {
  for (const [buttonId, panelId, options] of [['btn-radars', 'radars', radarsPanelOptions], ['btn-settings', 'settings', DOCKABLE_PANELS.settings]]) {
    const btn = document.getElementById(buttonId);
    if (!btn) continue;
    btn.textContent = PANEL_TITLES[panelId];
    btn.addEventListener('click', (e) => { e.stopPropagation(); toggleOrFocusPanel(panelId, options); });
  }
}

// Click-to-toggle for a panel reached via a single topbar button (as
// opposed to the Panels-section checkboxes, which are plain on/off): opens
// it and focuses it if it's not the active tab, closes it if it already is
// — the same "click again to dismiss" feel the old fixed-position toggle
// button had.
function toggleOrFocusPanel(id, addOptionsFn) {
  const existing = dock.api.getPanel(id);
  if (existing) {
    if (dock.api.activePanel === existing) dock.api.removePanel(existing);
    else existing.api.setActive();
  } else {
    dock.addPanel(addOptionsFn()).api.setActive();
  }
}

// Optional panels toggled from the radars-panel's "Panels" section (see
// initRadarPanel() in panels/radar-panel.js) — off by default so the map keeps maximum
// space until the user actually asks for one. Airport is additionally
// driven by radar coverage (see notifyCoverageChanged) — Settings/Squawk C/S
// have no radar tie and are purely manual. Future dockable panels (the new
// PAR scope, marshal stack, LSO, chat) register here too.
const DOCKABLE_PANELS = {
  // The flight strips (STATE-MODEL-PLAN-S3 Task 8): a column of its own beside the map, never a tab of the left cluster,
  // so the strips stay in view whatever else is open. 480 is the first-ever-launch width.
  strips: () => withRememberedPlacement('strips', {
    id: 'strips', component: 'strips', title: PANEL_TITLES.strips,
    position: besideMap('left'),
    initialWidth: 480,
  }, true),
  // Always a fresh split off map (nothing else ever anchors to its own
  // right side) — safe to unconditionally size from memory, see
  // withRememberedPlacement's `allowGridSize` comment below.
  settings: () => withRememberedPlacement('settings', {
    id: 'settings', component: 'settings', title: PANEL_TITLES.settings,
    position: besideMap('right'),
  }, true),
  airport: () => {
    const anchor = leftGroupAnchor('airport');
    return withRememberedPlacement('airport', {
      id: 'airport', component: 'airport', title: PANEL_TITLES.airport,
      position: anchor ? { referencePanel: anchor } : besideMap('left'),
    }, !anchor);
  },
  airspace: () => {
    const anchor = leftGroupAnchor('airspace');
    return withRememberedPlacement('airspace', {
      id: 'airspace', component: 'airspace', title: PANEL_TITLES.airspace,
      position: anchor ? { referencePanel: anchor } : besideMap('left'),
    }, !anchor);
  },
  // The station frequencies the controllers set (crc-sync docs/adr/0131). Everyone reads; any Primary edits.
  frequencies: () => {
    const anchor = leftGroupAnchor('frequencies');
    return withRememberedPlacement('frequencies', {
      id: 'frequencies', component: 'frequencies', title: PANEL_TITLES.frequencies,
      position: anchor ? { referencePanel: anchor } : besideMap('left'),
    }, !anchor);
  },
  // The PAR scope (crc-sync docs/adr/0190): the final controller's, in the left cluster.
  par: () => {
    const anchor = leftGroupAnchor('par');
    return withRememberedPlacement('par', {
      id: 'par', component: 'par', title: PANEL_TITLES.par,
      position: anchor ? { referencePanel: anchor } : besideMap('left'),
    }, !anchor);
  },
  // The radio (docs/adr/0158). No referencePanel/referenceGroup at all — dockview interprets a bare
  // `direction` as relative to the whole grid (confirmed against its
  // source: it hits the "orthogonalize" branch rather than splitting a
  // single panel), which is what makes this a genuine full-width bottom
  // strip rather than just "below the map panel" specifically. Re-adding it
  // this way after a close also always lands back as a fresh full-width
  // strip, regardless of how the rest of the grid has been rearranged
  // since — always a fresh strip, so (like settings) safe to size from
  // memory; 160 is just the first-ever-launch fallback.
  radio2: () => withRememberedPlacement('radio2', {
    id: 'radio2', component: 'radio2', title: PANEL_TITLES.radio2,
    position: { direction: 'below' },
    initialHeight: 160,
  }, true),
};

/** The panels that may be open several times, each with a view of its own. Another one is an entry here. */
const COPIES = Object.fromEntries(['airport', 'par'].map(id => [id, createDockCopies(() => dock, id, { max: 8, first: DOCKABLE_PANELS[id] })]));

function isDockPanelOpen(id) {
  if (!dock) return false;
  return COPIES[id] ? COPIES[id].isOpen() : !!dock.api.getPanel(id);
}

// `preserveFocus`: dockview's addPanel() focuses whatever it just added by
// default — fine for a deliberate "open this" click (Panels checkbox/pin),
// but wrong for a panel opening as a *side effect* of something else (radar
// implication, see notifyCoverageChanged): confirmed firsthand that gaining an
// airport radar yanked focus away from the panel the user was working in to
// the newly-opened Airport panel. It matters more now, not less — coverage can
// change because a colleague took a Position, i.e. with no local input at all.
function toggleDockPanel(id, open, { preserveFocus } = {}) {
  const optionsFn = DOCKABLE_PANELS[id];
  if (!optionsFn) return;
  if (!open && COPIES[id]) { COPIES[id].closeAll(); return; }
  const existing = COPIES[id] ? COPIES[id].isOpen() : dock.api.getPanel(id);
  if (open) {
    if (!existing) {
      const previousActive = preserveFocus ? dock.api.activePanel : null;
      const typedIn = preserveFocus ? everyDocument.activeElement : null;
      dock.addPanel(optionsFn());
      if (previousActive && dock.api.getPanel(previousActive.id)) previousActive.api.setActive();
      focusAcross(typedIn); // setActive() renders the panel anew, which takes the keyboard out of its field
    }
  } else if (existing) {
    dock.api.removePanel(existing);
  }
}

// ── Placement memory: floats per panel, sizes per side ───────────────────
// Closing an optional panel re-adds it later via a hardcoded `position` in
// DOCKABLE_PANELS/radarsPanelOptions/ensureTrackPanel, which loses whatever
// the user had actually set up. Two genuinely different things get
// remembered here, deliberately kept in separate caches because they don't
// generalize the same way:
//
//  - A panel dragged out into its own floating window. This is inherently
//    per-PANEL — a float belongs to exactly one panel, there's no "side" to
//    share it with — so it's kept in _panelFloats, keyed by panel id, and
//    restored verbatim (an absolute x/y/width/height against the window is
//    never ambiguous, regardless of what else is docked elsewhere).
//
//  - A docked panel's size. This is NOT really a per-panel thing: Track
//    Info, Radars, Airport, and Squawk C/S all share the same physical
//    column (LEFT_CLUSTER) — the "left side is 900px wide" fact belongs to
//    that side, not to whichever one of them happened to be open when it
//    was last resized. The very first version of this only remembered a
//    resized width against the one panel that was open at the time: resize
//    while Track is open, close Track, reopen Airport instead (still an
//    empty side, so still a fresh split) — and Airport had no memory of
//    its own, so it fell back to dockview's default ~50/50 split anyway.
//    Tracking size per PANEL_SIDE instead of per panel id fixes that: any
//    panel on a given side, however it gets reopened, restores that side's
//    last known size. Kept in _sideSizes, keyed by 'left'/'right'/'bottom'
//    (see PANEL_SIDE above) — and applied only when the panel reopening is
//    about to become the sole/first occupant of a fresh split for its side
//    (the `allowGridSize` argument each DOCKABLE_PANELS entry passes in,
//    true only when it computed no anchor/sibling to join). Deliberately
//    NOT applied when rejoining an EXISTING sibling group as a new tab —
//    reproduced firsthand that forcing a remembered size there fights
//    dockview's own splitview math (the group already has its own live,
//    correct size) and can balloon one panel across most of the screen
//    while squeezing every other one down to a sliver.
//
// There's no "about to be removed" dockview event to hook (only
// onDidLayoutChange, which fires after removal, by which point the
// panel's geometry is already gone) — instead this piggybacks on the same
// debounced onDidLayoutChange tick (plus a periodic backstop poll, see
// initDock()) saveDockLayout uses, recording every currently-open tracked
// panel's current placement each time: whichever was live right before a
// panel/side was later closed is what's still in the cache when it's
// reopened.
const PANEL_FLOAT_KEY = 'crc-desktop-panel-float';
const SIDE_SIZE_KEY = 'crc-desktop-side-size';
const PLACEMENT_TRACKED_IDS = ['track', 'radars', 'settings', 'airport', 'calls', 'radio2', 'strips'];

function _loadJSON(key) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

function _saveJSON(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch (_) {}
}

let _panelFloats = _loadJSON(PANEL_FLOAT_KEY); // panel id -> floating box
let _sideSizes = _loadJSON(SIDE_SIZE_KEY);     // 'left'/'right'/'bottom' -> {width, height}

function captureOpenPanelPlacements() {
  let floatsChanged = false;
  let sidesChanged = false;
  const besideAMap = _maps.list().length > 0; // without one the sides fill the window: no size anyone chose
  for (const id of PLACEMENT_TRACKED_IDS) {
    const panel = dock.api.getPanel(id);
    if (!inMainWindow(panel)) continue; // closed, or in a window of its own, whose size is no side's
    try {
      if (panel.api.location.type === 'floating') {
        const floatingGroup = dock.floatingGroups.find(g => g.group === panel.api.group);
        const box = floatingGroup && floatingGroup.overlay.toJSON();
        if (box && box.width > 0 && box.height > 0) {
          _panelFloats[id] = box;
          floatsChanged = true;
          continue;
        }
      } else if (panel.api.location.type === 'grid' && id in _panelFloats) {
        // Docked normally after previously having a remembered float. That
        // float no longer reflects where this panel belongs — without this,
        // it sits in _panelFloats forever (this cache is otherwise
        // write-only) and withRememberedPlacement keeps reapplying it on
        // every future reopen, so a panel the user re-docked and closed
        // normally comes back floating — unexpectedly, and "sometimes on
        // startup" (see DOCKABLE_PANELS) before this function has ever
        // run this session to notice they're docked.
        delete _panelFloats[id];
        floatsChanged = true;
      }
      // Docked (or a floating box that failed the sanity check above —
      // e.g. read mid-mutation). Read the size off the *group*, not the
      // panel: panel.api.width/height only updates for whichever tab in
      // the group is currently active — confirmed live (real mouse-drag
      // resize via CDP) that a background tab's own panel.api.width stays
      // stale at its original creation-time value forever, while
      // panel.api.group.api.width tracks the group's actual live box
      // regardless of which tab is active. Only overwrite with a real,
      // laid-out measurement; a 0/undefined width or height means dockview
      // hasn't measured it yet this tick (seen right after a fromJSON()
      // restore), and persisting that would later apply a degenerate
      // zero-size split.
      const w = panel.api.group.api.width, h = panel.api.group.api.height;
      const side = PANEL_SIDE[id];
      if (side && besideAMap && Number.isFinite(w) && w > 0 && Number.isFinite(h) && h > 0) {
        _sideSizes[side] = { width: w, height: h };
        sidesChanged = true;
      }
    } catch (err) {
      console.error(`[dock] failed to capture placement for panel '${id}':`, err.message);
    }
  }
  if (floatsChanged) _saveJSON(PANEL_FLOAT_KEY, _panelFloats);
  if (sidesChanged) _saveJSON(SIDE_SIZE_KEY, _sideSizes);
}

// Merges a remembered placement into freshly-computed addPanel() options.
// A remembered float always applies (never ambiguous). A remembered side
// size only applies when `allowGridSize` is true — see the big comment
// above for why.
function withRememberedPlacement(id, options, allowGridSize) {
  const box = _panelFloats[id];
  if (box) {
    const { width, height, top, bottom, left, right } = box;
    const position = {};
    if (typeof top === 'number') position.top = top;
    else if (typeof bottom === 'number') position.bottom = bottom;
    if (typeof left === 'number') position.left = left;
    else if (typeof right === 'number') position.right = right;
    const { position: _drop, ...rest } = options;
    return { ...rest, floating: { position, width, height } };
  }
  const sideSize = allowGridSize && _sideSizes[PANEL_SIDE[id]];
  if (sideSize) {
    const opts = { ...options };
    if (typeof sideSize.width === 'number') opts.initialWidth = sideSize.width;
    if (typeof sideSize.height === 'number') opts.initialHeight = sideSize.height;
    return opts;
  }
  return options;
}

// ── Coverage-driven panel visibility ────────────────────────────────────
// Holding a Position that grants a radar implying a panel (currently just
// airport-type radars → the Airport panel) opens it automatically; losing the
// last radar that implies it closes it again — unless the user has pinned it,
// which keeps it open until explicitly unpinned.
//
// The trigger used to be a user ticking a radar checkbox. Coverage follows the
// Positions the controller is signed on to now (crc-sync's docs/adr/0042), so the implication fires when
// a controller takes Tower or Approach — which is when they want the Airport
// panel anyway, and is a better signal than the one it replaced.
// Settings/Squawk C/S have no radar tie and aren't affected by any of this.
const RADAR_TYPE_TO_PANEL = { airport: 'airport' };

const PINNED_PANELS_KEY = 'crc-desktop-pinned-panels';

function _loadPinnedPanels() {
  try {
    const raw = localStorage.getItem(PINNED_PANELS_KEY);
    return raw ? JSON.parse(raw) : {};
  } catch (_) {
    return {};
  }
}

let _pinnedPanels = _loadPinnedPanels();

function isPanelPinned(id) {
  return !!_pinnedPanels[id];
}

function setPanelPinned(id, pinned) {
  _pinnedPanels[id] = pinned;
  try {
    localStorage.setItem(PINNED_PANELS_KEY, JSON.stringify(_pinnedPanels));
  } catch (_) {}
  // Clicking PIN happens from inside the radars-panel's Panels section —
  // preserve focus there too, same reasoning as notifyCoverageChanged.
  if (pinned) toggleDockPanel(id, true, { preserveFocus: true });
  else if (!isPanelImplied(id)) toggleDockPanel(id, false);
}

/** True if any radar in our current coverage implies this panel. */
function isPanelImplied(panelId) {
  for (const r of getActiveRadars()) {
    if (RADAR_TYPE_TO_PANEL[r.type] === panelId) return true;
  }
  return false;
}

// Called once per `coverage` message. Unlike the per-radar hook it replaces,
// this sees the whole set at once rather than one radar's transition — so it
// compares against what the implication last said and only acts on a change,
// which keeps the "manually closing an implied-open panel is not fought"
// property the old hook had for the same reason.
const _impliedPanelState = new Map(); // panelId -> was implied

export function notifyCoverageChanged() {
  for (const panelId of new Set(Object.values(RADAR_TYPE_TO_PANEL))) {
    const implied = isPanelImplied(panelId);
    if (implied === _impliedPanelState.get(panelId)) continue;
    _impliedPanelState.set(panelId, implied);
    if (implied) {
      toggleDockPanel(panelId, true, { preserveFocus: true });
    } else if (!isPanelPinned(panelId)) {
      toggleDockPanel(panelId, false);
    }
  }
}

// ── Legacy-panel adapter ───────────────────────────────────────────────────
// Wraps an existing static DOM subtree (still declared in index.html, still
// referenced internally via its own document.getElementById lookups) as a
// dockview panel, without rewriting any of that panel's internal logic.
//
// State is cached per domId in a module-level map, NOT per createComponent()
// call — this is load-bearing, not a micro-optimisation. dockview calls
// createComponent() again every time a panel is re-created (e.g. Track Info
// being closed and later reopened via ensureTrackPanel), and by then
// dockview has already detached the panel's original DOM node from the
// document — a fresh document.getElementById(domId) at that point returns
// null. Handing dockview `element: null` previously caused every re-add
// attempt to fail, and since each failed attempt still fired another
// layout-change event, the required-panel safety net kept rescheduling
// itself forever, pegging the renderer (reproduced reliably by closing
// every left-group tab back when Track Info was also force-restored).
// Caching the element the first time it's genuinely attached — and reusing
// that same (possibly since-detached, but still-alive-in-memory) reference
// on every later re-creation — sidesteps this entirely; re-appending an
// orphaned node is completely valid, it just can't be found by id anymore.
// The same cache also makes `initFn` genuinely run-once across
// close/reopen cycles, rather than re-wiring (and duplicating) its event
// listeners on every reopen.
const _legacyPanelState = new Map(); // domId -> { element, initialized, hooks }

function mountExistingPanel(domId, initFn) {
  let state = _legacyPanelState.get(domId);
  if (!state) {
    const element = document.getElementById(domId);
    if (!element) console.error(`[dock] no #${domId} element found in index.html — this panel will not render`);
    // Every docked panel fills its tab and scrolls rather than cut its UI off when sized smaller (H138 U12, layout.css
    // .dock-panel); a panel that must not scroll as a whole says so on its own id rule.
    if (element) element.classList.add('dock-panel');
    state = { element, initialized: false, hooks: null };
    _legacyPanelState.set(domId, state);
  }
  // See the .dock-unmounted rule (layout.css): every legacy-adapter div starts hidden in the static markup, since a panel
  // dockview hasn't placed has nowhere to go and would otherwise render inline wherever it sits in the HTML source. Shown
  // on every (re)creation, hidden again on dispose and by hideStrayLegacyPanels() (U-PANELS-GHOST).
  if (state.element) state.element.classList.remove('dock-unmounted');
  let visibilityDisposable = null;
  return {
    element: state.element,
    init(params) {
      // A restored layout's background tabs keep their element in <body> until first shown (dockview's default
      // 'onlyWhenVisible' renderer attaches only the active tab), so hideStrayLegacyPanels() hides them; dockview then
      // attaches them on tab select with the class still on and the panel painted empty. Un-hide on every show.
      if (params && params.api && params.api.onDidVisibilityChange) {
        visibilityDisposable = params.api.onDidVisibilityChange((event) => {
          if (event.isVisible && state.element) state.element.classList.remove('dock-unmounted');
        });
      }
      if (state.initialized) return;
      state.initialized = true;
      state.hooks = (initFn && initFn()) || null;
    },
    // Runs when dockview removes this panel (tab closed, checkbox
    // unchecked, etc). Panels whose init() wired up state that keeps
    // getting written to on a timer/broadcast regardless of visibility
    // (Track Info's _trackPanelId, updated by the periodic track-data tick)
    // need to clear that state here, or the next tick after close tries to
    // write into DOM that's no longer attached to the document and throws.
    dispose() {
      if (visibilityDisposable) visibilityDisposable.dispose();
      if (state.element) state.element.classList.add('dock-unmounted');
      if (state.hooks && state.hooks.onClose) state.hooks.onClose();
    },
    onShow() {
      if (state.hooks && state.hooks.onShow) state.hooks.onShow();
    },
  };
}

// U-PANELS-GHOST: a legacy panel's element that dockview created but does not hold must not paint. The case that showed
// it: a saved layout dockview cannot restore (it names a panel that no longer exists, such as the old Squawk C/S `calls`)
// throws partway through fromJSON(), after createComponent() has already un-hidden a sibling such as PANELS. dockview
// reverts, but a panel it created and never opened is never disposed, so its element stayed where index.html put it, a
// static block in <body> under the fixed #dock-root: its background hidden by the dock, its positioned toggles painted
// over the map and clickable. Any element outside #dock-root is not held by dockview, so it is hidden again here.
function hideStrayLegacyPanels() {
  const root = document.getElementById('dock-root');
  for (const { element } of _legacyPanelState.values()) {
    // One in another document is a popped-out panel, which dockview does hold.
    if (element && element.isConnected && element.ownerDocument === document && !(root && root.contains(element))) element.classList.add('dock-unmounted');
  }
}

// ── Layout persistence ─────────────────────────────────────────────────────

function buildDefaultDockLayout() {
  // Called directly during boot, before onDidLayoutChange is wired up (see
  // initDock()) — safe to add panels synchronously here. Track Info and
  // Radio are part of the default layout (nice to see on first launch,
  // matching what used to always be visible) even though neither is
  // restored later — ensureTrackPanel() and the checkbox in the
  // radars-panel's Panels section cover reopening them respectively.
  // No map: the first Position taken brings its own (docs/adr/0201).
  ensureTrackPanel();
  toggleDockPanel('radio2', true);
  // Settings/Airport/Squawk C/S intentionally NOT added here — they start
  // closed; the user opts in via the radars-panel's Panels checkboxes.
}

function saveDockLayout() {
  try {
    localStorage.setItem(DOCK_LAYOUT_KEY, JSON.stringify(dock.toJSON()));
  } catch (err) {
    console.error('[dock] failed to save layout:', err.message);
  }
}

/** @returns {object[]} the windows the layout had, whose panels stand in the main window for now (dock-popouts.js restore) */
function loadDockLayout() {
  try {
    const raw = localStorage.getItem(DOCK_LAYOUT_KEY);
    const { layout: saved, popouts } = dockPopouts(raw ? migrateMapPanels(JSON.parse(raw)) : null);
    const { layout, dropped } = pruneDockLayout(saved, new Set(Object.keys(PANEL_COMPONENTS)));
    if (dropped.length) console.warn(`[dock] the saved layout's ${dropped.join(', ')} no longer exist${dropped.length === 1 ? 's' : ''}: left out`);
    if (layout) {
      dock.fromJSON(layout);
      return popouts;
    }
  } catch (err) {
    console.error('[dock] failed to restore saved layout, using default:', err.message);
  }
  buildDefaultDockLayout();
  return [];
}
