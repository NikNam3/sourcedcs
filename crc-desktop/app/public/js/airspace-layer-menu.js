'use strict';

// The airspace layer menu: which airspaces and layers the map shows (docs/wip/DES-AIRSPACE.md §3.8). The model is a set of pure
// functions (tests/airspace-layer-menu.test.mjs); the DOM half is `mountAirspaceLayerMenu`.
//
// THE WHOLE RULE: an airspace shows when its layer is on and, if it has a switch of its own, that says so; otherwise when its kind is
// on and, where it can be hot or cold, its state. By default everything is on but the classes (they would crowd the scope) and the
// centrelines. The published points are a layer here too (published-points-layer.js) and touch no airspace. A per-user display preference (`settings.airspaceMenu`), the own switches keyed by theater. Never on the wire.

import { windowOf } from './windows.js';

export const MENU_LAYERS = ['outlines', 'labels', 'corridors', 'centrelines', 'points'];
export const LAYER_LABELS = { outlines: 'Outlines', labels: 'Labels', corridors: 'Route corridors', centrelines: 'Route centrelines', points: 'Points' };
export const MENU_KINDS = ['MOA', 'RESTRICTED', 'PROHIBITED', 'WARNING', 'DANGER', 'ATCAA', 'ALERT', 'CFA', 'NSA', 'ROUTE', 'JURISDICTION'];
export const MENU_STATES = ['HOT', 'COLD'];

export function defaultMenu() {
  return {
    layers: { outlines: true, labels: true, corridors: true, centrelines: false, points: false },
    kinds: Object.fromEntries(MENU_KINDS.map(k => [k, k !== 'JURISDICTION'])),
    states: Object.fromEntries(MENU_STATES.map(s => [s, true])),
    overrides: {}, // theater -> { airspaceId: 'on' | 'off' }
  };
}

const bool = (v, d) => (typeof v === 'boolean' ? v : d);

/** A menu read back from storage: unknown keys dropped, wrong types replaced by the default. */
export function sanitizeMenu(raw) {
  const d = defaultMenu();
  if (!raw || typeof raw !== 'object') return d;
  for (const k of MENU_LAYERS) d.layers[k] = bool(raw.layers && raw.layers[k], d.layers[k]);
  for (const k of MENU_KINDS) d.kinds[k] = bool(raw.kinds && raw.kinds[k], d.kinds[k]);
  for (const k of MENU_STATES) d.states[k] = bool(raw.states && raw.states[k], d.states[k]);
  if (raw.overrides && typeof raw.overrides === 'object') {
    for (const [theater, map] of Object.entries(raw.overrides)) {
      if (!map || typeof map !== 'object') continue;
      const clean = {};
      for (const [id, v] of Object.entries(map)) if (v === 'on' || v === 'off') clean[id] = v;
      if (Object.keys(clean).length) d.overrides[theater] = clean;
    }
  }
  return d;
}

const clone = (m) => JSON.parse(JSON.stringify(m));
export function setLayer(menu, key, on) { const m = clone(menu); m.layers[key] = !!on; return m; }
export function setKind(menu, key, on) { const m = clone(menu); m.kinds[key] = !!on; return m; }
export function setState(menu, key, on) { const m = clone(menu); m.states[key] = !!on; return m; }
/** 'filter' removes the individual setting; 'on' / 'off' set it for this theater. */
export function setOverride(menu, theater, id, value) {
  const m = clone(menu);
  const t = { ...(m.overrides[theater] || {}) };
  if (value === 'on' || value === 'off') t[id] = value; else delete t[id];
  if (Object.keys(t).length) m.overrides[theater] = t; else delete m.overrides[theater];
  return m;
}
export function overrideOf(menu, theater, id) { return (menu.overrides[theater] && menu.overrides[theater][id]) || 'filter'; }
export function resetMenu() { return defaultMenu(); }
export function isDefaultMenu(menu) { return JSON.stringify(sanitizeMenu(menu)) === JSON.stringify(defaultMenu()); }
/** An override for an airspace that no longer exists in this theater is dropped. */
export function pruneOverrides(menu, theater, existingIds) {
  const t = menu.overrides[theater]; if (!t) return menu;
  const keep = Object.fromEntries(Object.entries(t).filter(([id]) => existingIds.includes(id)));
  if (Object.keys(keep).length === Object.keys(t).length) return menu;
  const m = clone(menu); if (Object.keys(keep).length) m.overrides[theater] = keep; else delete m.overrides[theater];
  return m;
}

/** What kind of airspace it is, as one of MENU_KINDS. */
export const kindOf = (area) => (area.kind === 'AREA' ? area.type : area.kind);
const hasOutline = (area) => (area.kind === 'ROUTE' ? area.legs.length >= 2 : !!area.geometry);

/** @returns {'HOT'|'COLD'|null} null for one that is never either */
export function stateOf(area, rows) {
  if (area.alwaysHot) return 'HOT';
  if (!area.bookable) return null;
  return rows.some(r => r.airspaceId === area.id && r.hot) ? 'HOT' : 'COLD';
}

/**
 * What the menu does with one area: `{ shown, override, word, drawsCorridor, drawsCentreline, drawsLabel }`; `word` is the grey word
 * beside its switch: "shown", "hidden" or "no outline".
 */
export function decide(area, state, menu, theater) {
  const override = overrideOf(menu, theater, area.id);
  const wanted = override === 'filter' ? menu.kinds[kindOf(area)] && (state === null || menu.states[state]) : override === 'on';
  const route = area.kind === 'ROUTE';
  const layerOn = route ? menu.layers.corridors || menu.layers.centrelines : menu.layers.outlines;
  const outline = hasOutline(area);
  const shown = wanted && layerOn && outline;
  return {
    shown, override,
    word: !outline ? 'no outline' : shown ? 'shown' : 'hidden',
    drawsCorridor: shown && route && menu.layers.corridors,
    drawsCentreline: shown && route && menu.layers.centrelines,
    drawsLabel: shown && menu.layers.labels,
  };
}

/** The list of areas: by kind in the menu's order, then code, filtered by the search box. */
export function checklistGroups(areas, query) {
  const q = query.trim().toLowerCase();
  const found = areas.filter(a => [a.id, a.name].some(t => t.toLowerCase().includes(q))).sort((a, b) => a.id.localeCompare(b.id));
  return MENU_KINDS.map(kind => ({ kind, areas: found.filter(a => kindOf(a) === kind) })).filter(g => g.areas.length > 0);
}

// ── the DOM half ────────────────────────────────────────────────────────────────────────────────

const _el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };

/**
 * Draw the menu into `host` and keep it in step. `setMenu(menu)` stores it and redraws the map.
 * @returns {{ refresh() }} to call when the airspaces change
 */
export function mountAirspaceLayerMenu(host, { getMenu, setMenu, getAreas, getRows, getTheater }) {
  let query = '';
  host.classList.add('aslm');
  const root = _el('div', 'aslm-body');
  host.appendChild(root);
  const change = (menu) => { setMenu(menu); render(); };

  const check = (label, checked, onToggle, dotted) => {
    const l = _el('label', 'aslm-check');
    const i = document.createElement('input'); i.type = 'checkbox'; i.checked = checked;
    i.addEventListener('change', () => onToggle(i.checked));
    l.append(i, document.createTextNode(label));
    if (dotted) l.appendChild(_el('span', 'aslm-dot', '•'));
    return l;
  };

  function head(menu) {
    const bar = _el('div', 'aslm-head');
    const reset = _el('button', 'aslm-reset', 'Reset'); reset.type = 'button';
    reset.disabled = isDefaultMenu(menu);
    reset.addEventListener('click', () => change(resetMenu()));
    bar.append(_el('span', 'aslm-title', 'ON THE MAP'), reset);
    return bar;
  }

  function section(title, group, keys, set, labels = {}) {
    const menu = getMenu();
    const row = _el('div', 'aslm-checks');
    for (const k of keys) row.appendChild(check(labels[k] ?? k, menu[group][k], (on) => change(set(getMenu(), k, on)), menu[group][k] !== defaultMenu()[group][k]));
    return [_el('div', 'aslm-section', title), row];
  }

  function areaRow(area, menu, theater) {
    const state = stateOf(area, getRows());
    const dec = decide(area, state, menu, theater);
    const row = _el('div', 'aslm-row');
    const name = _el('div', 'aslm-name'); name.title = area.name;
    name.append(_el('div', '', area.id), _el('div', 'aslm-sub', state ?? ''));
    const seg = _el('span', 'aslm-seg');
    for (const [v, label] of [['filter', 'Filter'], ['on', 'On'], ['off', 'Off']]) {
      const b = _el('button', 'aslm-seg-btn', label); b.type = 'button';
      b.setAttribute('aria-pressed', String(dec.override === v));
      b.addEventListener('click', () => change(setOverride(getMenu(), theater, area.id, v)));
      seg.appendChild(b);
    }
    row.append(name, seg, _el('span', 'aslm-word', dec.word));
    return row;
  }

  function list(menu, theater) {
    const box = _el('div', 'aslm-list');
    const areas = getAreas();
    if (areas.length === 0) box.appendChild(_el('div', 'aslm-empty', 'No airspaces.'));
    for (const g of checklistGroups(areas, query)) box.append(_el('div', 'aslm-group', g.kind), ...g.areas.map(a => areaRow(a, menu, theater)));
    return box;
  }

  function render() {
    const menu = getMenu(); const theater = getTheater();
    const at = windowOf(root).document.activeElement;
    const keepSearch = at?.classList?.contains('aslm-search') && root.contains(at);
    const search = _el('input', 'aslm-search'); search.type = 'text'; search.placeholder = 'Search by code or name'; search.value = query;
    search.addEventListener('input', () => { query = search.value; render(); });
    root.replaceChildren(head(menu), ...section('LAYERS', 'layers', MENU_LAYERS, setLayer, LAYER_LABELS), ...section('KIND', 'kinds', MENU_KINDS, setKind),
      ...section('STATE', 'states', MENU_STATES, setState), _el('div', 'aslm-section', `EACH AIRSPACE · ${theater || 'no mission'}`), search, list(menu, theater));
    if (keepSearch) { search.focus(); search.setSelectionRange(query.length, query.length); }
  }
  render();
  return { refresh: render };
}
