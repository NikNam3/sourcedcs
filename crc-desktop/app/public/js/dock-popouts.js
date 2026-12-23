'use strict';

// A dock panel in a window of its own, for a second screen: out by the button in its group's header, back by the same button
// or by closing the window. dockview moves the panel's elements (popout.html is an empty page); windows.js makes the rest of
// the client hear them there.

import { cleanBox } from './dock-layout-popouts.js';
import { windowClosing, windowOpened } from './windows.js';

const BOXES_KEY = 'crc-desktop-panel-window'; // panel id -> the window it last had
const OPEN_MS = 10000;                        // a window that has not opened by then is not waited for
const OUT = 'M5 2H2v8h8V7M7 2h3v3M10 2L5.5 6.5';
const BACK = 'M5 2H2v8h8V7M9 6H6V3M6 6l4-4';

const isOut = (group) => group.api.location.type === 'popout';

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
  let restoring = false;

  /** @returns {Promise<boolean>} false: no window opened, and the panels are where they were */
  async function open(panels, box) {
    const dock = getDock();
    const [first, ...rest] = panels;
    const whole = first.group.panels.every(p => panels.includes(p));
    const place = box && { ...box, left: box.left - screenX, top: box.top - screenY }; // dockview adds the main window's place
    const ok = await dock.addPopoutGroup(whole ? first.group : first, {
      popoutUrl: '/popout.html',
      ...(place && { position: place }),
      // Both before dockview's own `load` and close steps: the window is ready when the panel arrives, and there when it leaves.
      onDidOpen: ({ window: win }) => win.addEventListener('load', () => windowOpened(win)),
      onWillClose: ({ window: win }) => { windowClosing(win); onClosed(); },
    });
    if (ok && !whole) for (const panel of rest) panel.api.moveTo({ group: first.group });
    return ok;
  }

  const popOut = (panel) => open([panel], cleanBox(boxes[panel.id]));

  return {
    /** The saved windows, one after the other, once their panels stand in the main window (dock-layout-popouts.js). */
    async restore(popouts) {
      if (!popouts.length) return;
      restoring = true;
      try {
        for (const { views, active, box } of popouts) {
          const api = getDock().api;
          const panels = views.map(id => api.getPanel(id)).filter(Boolean);
          if (!panels.length) continue;
          const opened = open(panels, box);
          await Promise.race([opened, new Promise(done => { setTimeout(done, OPEN_MS); })]);
          api.getPanel(active)?.api.setActive();
        }
        window.focus(); // each new window took the focus
      } finally { restoring = false; }
    },
    /** The layout is not yet the one that was saved. */
    isRestoring: () => restoring,

    /** Each window's name, and its place for the next time its panels are popped out. */
    note() {
      const before = JSON.stringify(boxes);
      for (const group of getDock().groups) {
        if (!isOut(group)) continue;
        const win = group.api.getWindow();
        if (!win || win.closed) continue;
        win.document.title = group.activePanel?.title ?? 'CRC';
        const box = cleanBox({ left: win.screenX, top: win.screenY, width: win.innerWidth, height: win.innerHeight });
        if (box) for (const { id } of group.panels) boxes[id] = box;
      }
      if (JSON.stringify(boxes) === before) return;
      try { localStorage.setItem(BOXES_KEY, JSON.stringify(boxes)); } catch (_) { /* no storage: the place is not kept */ }
    },

    /** The button at the right of every group's header (dockview's createRightHeaderActionComponent). */
    headerButton(group) {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = 'dock-window-btn';
      const draw = () => {
        const out = isOut(group);
        element.title = out ? 'Put back into the main window' : 'Open in its own window';
        element.replaceChildren(icon(out ? BACK : OUT));
      };
      element.addEventListener('click', () => {
        if (isOut(group)) group.api.getWindow().close(); // as closing it by hand: dockview puts the panels back
        else if (group.activePanel) popOut(group.activePanel);
      });
      let moved = null;
      return {
        element,
        init({ api }) { moved = api.onDidLocationChange(draw); draw(); },
        dispose() { moved?.dispose(); },
      };
    },
  };
}
