'use strict';

// A dock panel in a window of its own, for a second screen: out by the button in its group's header, back by the same button
// or by closing the window. A window can be split like the main one (docs/adr/0217). dockview moves the panel's elements
// (popout.html is an empty page); windows.js makes the rest of the client hear them there.

import { cleanBox, splitViews } from './dock-layout-popouts.js';
import { canFullScreen, FULL_SCREEN_ICON, isFullScreen, onFullScreenChange, setFullScreen, toggleFullScreen } from './full-screen.js';
import { windowClosing, windowOpened } from './windows.js';

const BOXES_KEY = 'crc-desktop-panel-window'; // panel id -> the window it last had, `full`: it filled the screen
const OPEN_MS = 10000;                        // a window that has not opened by then is not waited for
const OUT = 'M5 2H2v8h8V7M7 2h3v3M10 2L5.5 6.5';
const BACK = 'M5 2H2v8h8V7M9 6H6V3M6 6l4-4';

const isOut = (group) => group.api.location.type === 'popout';
const has = (panel) => !!panel;

function loadBoxes() {
  try { return JSON.parse(localStorage.getItem(BOXES_KEY)) ?? {}; } catch (_) { return {}; }
}

function icon(path) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 12 12');
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  line.setAttribute('d', path);
  svg.append(line);
  return svg;
}

/**
 * @param {() => object} getDock the dockview instance (its groups are made while it is still being built)
 * @param {{ onClosed: () => void }} on `onClosed`: a window is closing, its panels are on their way back
 */
export function createDockPopouts(getDock, { onClosed }) {
  const boxes = loadBoxes();
  const headers = new Set(); // each group header's `draw`
  let restoring = false;

  /** @returns {Promise<boolean>} false: no window opened, and the panels are where they were */
  async function open(panels, box) {
    const dock = getDock();
    const [first, ...rest] = panels;
    const whole = first.group.panels.every(p => panels.includes(p));
    const ok = await dock.addPopoutGroup(whole ? first.group : first, {
      popoutUrl: '/popout.html',
      ...(box && { position: box }),
      // Both before dockview's own `load` and close steps: the window is ready when the panel arrives, and there when it leaves.
      onDidOpen: ({ window: win }) => win.addEventListener('load', () => windowOpened(win)),
      onWillClose: ({ window: win }) => { windowClosing(win); onClosed(); },
    });
    if (ok && !whole) for (const panel of rest) panel.api.moveTo({ group: first.group });
    if (ok && boxes[first.id]?.full) setFullScreen(first.group.api.getWindow().name, true);
    return ok;
  }

  const popOut = (panel) => open([panel], cleanBox(boxes[panel.id]));
  const groupsIn = (win) => getDock().groups.filter(g => isOut(g) && g.api.getWindow() === win);

  /** Splits a window's one group, which holds every panel of `split`, as it was. `width`, `height`: the room it has. */
  function splitUp(split, group, { width, height }) {
    const panelsOf = (part) => splitViews(part).map(id => getDock().api.getPanel(id)).filter(has);
    if (split.views) { getDock().api.getPanel(split.active)?.api.setActive(); return; }
    const parts = split.children.filter(part => panelsOf(part).length); // a panel this build no longer has is not there
    const all = parts.reduce((sum, part) => sum + part.size, 0);
    let last = group;
    const placed = parts.map((part, i) => {
      if (i) {
        const [first, ...rest] = panelsOf(part);
        first.api.moveTo({ group: last, position: split.row ? 'right' : 'bottom' });
        for (const panel of rest) panel.api.moveTo({ group: first.group });
        last = first.group;
      }
      const share = part.size / all;
      return { part, group: last, room: split.row ? { width: width * share, height } : { width, height: height * share } };
    });
    for (const { group: g, room } of placed.slice(0, -1)) g.api.setSize(split.row ? { width: room.width } : { height: room.height });
    for (const { part, group: g, room } of placed) splitUp(part, g, room);
  }

  /** The group at the top right of its window, whose header has the window's own button. */
  function isTopRight(group) {
    const at = (g) => g.element.getBoundingClientRect();
    const own = at(group);
    return groupsIn(group.api.getWindow()).every(g => { const other = at(g); return other.top > own.top + 1 || (other.top > own.top - 1 && other.right <= own.right + 1); });
  }

  const redraw = () => headers.forEach(draw => draw());
  onFullScreenChange(redraw);

  return {
    /** The saved windows, one after the other, once their panels stand in the main window (dock-layout-popouts.js). */
    async restore(popouts) {
      if (!popouts.length) return;
      restoring = true;
      try {
        for (const { splits, box } of popouts) {
          const api = getDock().api;
          const panels = splitViews(splits).map(id => api.getPanel(id)).filter(has);
          if (!panels.length) continue;
          const opened = open(panels, cleanBox(boxes[panels[0].id]) ?? box); // the layout's own box is the screen while it is filled
          const ok = await Promise.race([opened, new Promise(done => { setTimeout(done, OPEN_MS); })]);
          if (!ok) continue; // its panels are in the main window
          const { group } = panels[0], win = group.api.getWindow();
          splitUp(splits, group, { width: win.innerWidth, height: win.innerHeight });
        }
        window.focus(); // each new window took the focus
      } finally { restoring = false; }
    },
    /** The layout is not yet the one that was saved. */
    isRestoring: () => restoring,
    /** The groups may stand elsewhere than before. */
    redraw,

    /** Each window's name, and its place for the next time its panels are popped out. */
    note() {
      const before = JSON.stringify(boxes);
      for (const win of new Set(getDock().groups.filter(isOut).map(g => g.api.getWindow()))) {
        if (!win || win.closed) continue;
        const groups = groupsIn(win);
        win.document.title = groups.map(g => g.activePanel?.title).filter(Boolean).join(', ') || 'CRC';
        const box = cleanBox({ left: win.screenX, top: win.screenY, width: win.innerWidth, height: win.innerHeight });
        if (!box) continue;
        const full = isFullScreen(win.name);
        // While it fills the screen, the place it goes back to stays the one it had.
        for (const { id } of groups.flatMap(g => g.panels)) boxes[id] = full ? { ...(cleanBox(boxes[id]) ?? box), full } : box;
      }
      if (JSON.stringify(boxes) === before) return;
      try { localStorage.setItem(BOXES_KEY, JSON.stringify(boxes)); } catch (_) { /* no storage: the place is not kept */ }
    },

    /** The buttons at the right of every group's header (dockview's createRightHeaderActionComponent). */
    headerButtons(group) {
      const element = document.createElement('div');
      element.className = 'dock-header-btns';
      const [fill, move] = ['dock-full-btn', 'dock-window-btn'].map((className) => {
        const button = document.createElement('button');
        button.type = 'button';
        button.className = className;
        element.append(button);
        return button;
      });
      fill.append(icon(FULL_SCREEN_ICON));
      const draw = () => {
        const out = isOut(group);
        move.title = out ? 'Put back into the main window' : 'Open in its own window';
        move.replaceChildren(icon(out ? BACK : OUT));
        fill.hidden = !(out && canFullScreen() && isTopRight(group));
        fill.title = out && isFullScreen(group.api.getWindow().name) ? 'Leave full screen (F11)' : 'Full screen (F11)';
      };
      headers.add(draw);
      fill.addEventListener('click', () => toggleFullScreen(group.api.getWindow().name));
      move.addEventListener('click', () => {
        if (!isOut(group)) { if (group.activePanel) popOut(group.activePanel); return; }
        const win = group.api.getWindow();
        if (groupsIn(win).length > 1) group.api.moveTo({ position: 'left' }); // where dockview puts it when the window closes
        else win.close(); // as closing it by hand: dockview puts the panels back
      });
      let moved = null;
      return {
        element,
        init({ api }) { moved = api.onDidLocationChange(draw); draw(); },
        dispose() { headers.delete(draw); moved?.dispose(); },
      };
    },
  };
}
