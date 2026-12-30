'use strict';

/* Full screen in the main process (window-full-screen.js): only the main page asks, for a window it names, and it hears of every change. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { watchFullScreen } = require('../window-full-screen');

function fakeWindow() {
  const win = Object.assign(new EventEmitter(), { full: false, gone: false, webContents: { sent: [], send(...args) { this.sent.push(args); } } });
  win.isDestroyed = () => win.gone;
  win.isFullScreen = () => win.full;
  win.setFullScreen = (on) => { win.full = on; win.emit(on ? 'enter-full-screen' : 'leave-full-screen'); };
  win.destroy = () => { win.gone = true; win.emit('closed'); };
  return win;
}

test('the main page fills and empties the screen with the window it names', () => {
  const main = fakeWindow(), child = fakeWindow(), ipc = new EventEmitter();
  watchFullScreen(main, ipc).add('1-4', child);
  const ask = (name, on, sender = main.webContents) => ipc.emit('full-screen-set', { sender }, name, on);
  ask('1-4', true);
  assert.deepEqual([main.full, child.full], [false, true]);
  ask('', true);
  ask('1-4', false);
  assert.deepEqual([main.full, child.full], [true, false]);
  assert.deepEqual(main.webContents.sent, [['full-screen', '1-4', true], ['full-screen', '', true], ['full-screen', '1-4', false]]);
  ask('', false, child.webContents);
  ask('nobody', true);
  assert.equal(main.full, true, 'another page may not ask');
});

test('a page loaded anew learns that the window is already full; a closed window is forgotten', () => {
  const main = fakeWindow(), child = fakeWindow(), ipc = new EventEmitter();
  watchFullScreen(main, ipc).add('1-4', child);
  main.full = true;
  ipc.emit('full-screen-set', { sender: main.webContents }, '', true);
  assert.deepEqual(main.webContents.sent, [['full-screen', '', true]]);
  child.destroy();
  assert.deepEqual(main.webContents.sent.at(-1), ['full-screen', '1-4', false]);
  ipc.emit('full-screen-set', { sender: main.webContents }, '1-4', true);
  assert.equal(child.full, false);
  main.destroy();
  assert.equal(ipc.listenerCount('full-screen-set'), 0);
});
