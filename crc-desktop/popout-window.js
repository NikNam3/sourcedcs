'use strict';

// A popped-out dock panel's window (app/public/js/dock-popouts.js), as the main process sees it: which URL may open one, where
// it stands, and what it may not do. Apart from main.js so it can be unit tested without Electron (as external-link.js).

const { CASDOOR_POPUP_WEB_PREFERENCES, isLocalAppUrl } = require('./external-link');

const PAGE = '/popout.html';
const MIN = Object.freeze({ width: 240, height: 160 });
const TITLE_BAR = 30;   // its height, about: the part of the window a hand can move it by
const GRIP_WIDTH = 80;  // so much of it must be on a screen

/** The one page that may open as a window of ours: the empty popout page of the local server. */
function isPopoutUrl(url, port) {
  if (!isLocalAppUrl(url, port)) return false;
  const { pathname, search, username, password } = new URL(url);
  return pathname === PAGE && !search && !username && !password;
}

/** `top=10,left=20,width=300,height=400`, as window.open got it, in whole pixels; what is missing is absent. */
function readFeatures(features) {
  const read = {};
  for (const part of String(features || '').split(',')) {
    const [key, value] = part.split('=').map(s => s.trim());
    const n = Math.round(Number(value));
    if (['top', 'left', 'width', 'height'].includes(key) && value && Number.isFinite(n)) read[key] = n;
  }
  return read;
}

const shared = (from, size, areaFrom, areaSize) => Math.max(0, Math.min(from + size, areaFrom + areaSize) - Math.max(from, areaFrom));
const clamp = (v, low, high) => Math.max(low, Math.min(v, Math.max(low, high)));

/**
 * Where the window stands: as asked while its title bar is on a screen, else moved onto the screen it overlaps most, else
 * the first (its own is gone).
 * @param {string} features window.open's
 * @param {{ x: number, y: number, width: number, height: number }[]} areas the screens' work areas, the primary first
 */
function popoutBounds(features, areas) {
  const { left, top, width = 800, height = 600 } = readFeatures(features);
  const size = { width: Math.max(MIN.width, width), height: Math.max(MIN.height, height) };
  const placed = left !== undefined && top !== undefined;
  if (!areas.length) return placed ? { x: left, y: top, ...size } : size;
  const wanted = { x: left ?? areas[0].x, y: top ?? areas[0].y, ...size };
  const held = areas.some(a => shared(wanted.x, wanted.width, a.x, a.width) >= GRIP_WIDTH && shared(wanted.y, TITLE_BAR, a.y, a.height) >= TITLE_BAR / 2);
  if (held) return wanted;
  const seen = (a) => shared(wanted.x, wanted.width, a.x, a.width) * shared(wanted.y, wanted.height, a.y, a.height);
  const area = areas.reduce((best, a) => (seen(a) > seen(best) ? a : best));
  const fit = { width: Math.min(size.width, area.width), height: Math.min(size.height, area.height) };
  return { x: clamp(wanted.x, area.x, area.x + area.width - fit.width), y: clamp(wanted.y, area.y, area.y + area.height - fit.height), ...fit };
}

/** The BrowserWindow options: the main window's isolation and sandbox, and no preload, since it runs nothing of ours. */
function popoutWindowOptions(features, areas) {
  return {
    ...popoutBounds(features, areas),
    useContentSize: true, // the page asks for the size its content had
    autoHideMenuBar: true,
    backgroundColor: '#0d0d0d',
    webPreferences: { ...CASDOOR_POPUP_WEB_PREFERENCES },
  };
}

/**
 * The popped-out windows of `main`. They open nothing and stay on their page; they go when the main window does, and while one
 * is open the main window draws on although it is covered or minimized, since every panel is drawn by its page.
 * @param {object} main the main BrowserWindow
 * @param {{ port: number, throttled: boolean, css: string }} o `throttled`: the main window may rest in the background when there is none
 *   @param {(name: string, child: object) => void} [o.onOpen] a window opened, with its frame name
 */
function watchPopouts(main, { port, throttled, css, onOpen }) {
  const open = new Set();
  main.webContents.on('did-create-window', (child, { url, frameName }) => {
    if (!isPopoutUrl(url, port)) return; // the login popup
    open.add(child);
    onOpen?.(frameName, child);
    main.webContents.setBackgroundThrottling(false);
    child.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    for (const event of ['will-navigate', 'will-redirect']) {
      child.webContents.on(event, (e, to) => { if (!isPopoutUrl(to, port)) e.preventDefault(); });
    }
    child.webContents.on('did-finish-load', () => { child.webContents.insertCSS(css); });
    child.on('closed', () => {
      open.delete(child);
      if (!open.size && throttled && !main.isDestroyed()) main.webContents.setBackgroundThrottling(true);
    });
  });
  main.on('closed', () => { for (const child of [...open]) if (!child.isDestroyed()) child.destroy(); });
}

module.exports = { isPopoutUrl, popoutBounds, popoutWindowOptions, watchPopouts };
