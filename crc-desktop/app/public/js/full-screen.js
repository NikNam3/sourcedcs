'use strict';

// Full screen, for the main window and each popped-out one (docs/adr/0217). The windows are Electron's (window-full-screen.js): the
// page's own full screen would end on Esc, which closes popups here. F11 is Electron's menu's; both come back as the same event.
// Without Electron (a browser, the tests) there are no buttons.

export const MAIN_WINDOW = ''; // a popped-out window goes by its `window.name`
export const FULL_SCREEN_ICON = 'M2 4.5V2h2.5M7.5 2H10v2.5M10 7.5V10H7.5M4.5 10H2V7.5';
const KEY = 'crc-desktop-full-screen'; // the main window's; a popped-out one's is kept with its place (dock-popouts.js)

const filled = new Set(); // the windows that fill the screen
const heard = new Set();
let bridge = null;

export const canFullScreen = () => !!bridge;
export const isFullScreen = (name) => filled.has(name);
export function setFullScreen(name, on) { bridge?.setFullScreen(name, on); }
export const toggleFullScreen = (name) => setFullScreen(name, !isFullScreen(name));
/** @param {() => void} fn */
export function onFullScreenChange(fn) { heard.add(fn); }

/** Starts it, with the main window as it was when CRC was closed. @param {HTMLButtonElement} button the top bar's */
export function initMainFullScreen(button) {
  bridge = window.crcWindow ?? null;
  if (!bridge) return;
  const draw = () => { button.title = isFullScreen(MAIN_WINDOW) ? 'Leave full screen (F11)' : 'Full screen (F11)'; };
  const line = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  line.setAttribute('d', FULL_SCREEN_ICON);
  button.querySelector('svg').append(line);
  button.hidden = false;
  button.addEventListener('click', () => toggleFullScreen(MAIN_WINDOW));
  draw();
  const wasFull = localStorage.getItem(KEY) === '1';
  bridge.onFullScreen((name, on) => {
    if (on) filled.add(name); else filled.delete(name);
    if (name === MAIN_WINDOW) { localStorage.setItem(KEY, on ? '1' : '0'); draw(); }
    for (const fn of heard) fn();
  });
  if (wasFull) setFullScreen(MAIN_WINDOW, true);
}
