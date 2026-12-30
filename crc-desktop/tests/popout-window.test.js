'use strict';

/* The popped-out panels' windows in the main process (popout-window.js): the one page that may open, on a screen that is
   there, sandboxed, and gone with the main window. */

const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('fs');
const path = require('path');
const { isPopoutUrl, popoutBounds, popoutWindowOptions, watchPopouts } = require('../popout-window');

const PORT = 3100;
const PAGE = `http://localhost:${PORT}/popout.html`;
const LEFT = { x: 0, y: 0, width: 1920, height: 1040 };
const RIGHT = { x: 1920, y: 0, width: 1920, height: 1040 };

test('only the local server\'s popout page opens', () => {
  assert.equal(isPopoutUrl(PAGE, PORT), true);
  for (const url of [`http://localhost:${PORT}/`, `http://localhost:${PORT}/index.html`, `http://localhost:${PORT}/popout.html/x`, `${PAGE}?x=1`,
    'http://localhost:3101/popout.html', `http://localhost.evil.com:${PORT}/popout.html`, `http://localhost:${PORT}@evil.com/popout.html`,
    `http://u:p@localhost:${PORT}/popout.html`, 'https://evil.com/popout.html', 'file:///popout.html', 'about:blank', 'garbage', undefined]) {
    assert.equal(isPopoutUrl(url, PORT), false, String(url));
  }
});

test('a window stands where it was asked to while its title bar is on a screen', () => {
  assert.deepEqual(popoutBounds('top=40,left=2000,width=900,height=700', [LEFT, RIGHT]), { x: 2000, y: 40, width: 900, height: 700 });
  assert.deepEqual(popoutBounds('top=40.4,left=-500,width=900,height=700', [LEFT]), { x: -500, y: 40, width: 900, height: 700 });
});

test('with its screen gone it stands whole on one that is there', () => {
  assert.deepEqual(popoutBounds('top=40,left=2000,width=900,height=700', [LEFT]), { x: 1020, y: 40, width: 900, height: 700 });
  assert.deepEqual(popoutBounds('top=-32000,left=-32000,width=900,height=700', [LEFT, RIGHT]), { x: 0, y: 0, width: 900, height: 700 });
  assert.deepEqual(popoutBounds('top=5000,left=9000,width=4000,height=3000', [LEFT]), LEFT);
  assert.deepEqual(popoutBounds('top=-200,left=2100,width=900,height=700', [LEFT, RIGHT]), { x: 2100, y: 0, width: 900, height: 700 }, 'the title bar above the screen');
});

test('odd features still give a window with a size', () => {
  assert.deepEqual(popoutBounds('', [LEFT]), { x: 0, y: 0, width: 800, height: 600 });
  assert.deepEqual(popoutBounds('width=1,height=NaN,left=,evil=1', [LEFT]), { x: 0, y: 0, width: 240, height: 600 });
});

test('its page is isolated and sandboxed, with no preload', () => {
  const { webPreferences, useContentSize } = popoutWindowOptions('', [LEFT]);
  assert.deepEqual(webPreferences, { contextIsolation: true, nodeIntegration: false, sandbox: true, preload: undefined });
  assert.equal(useContentSize, true);
});

function fakeWindow() {
  const win = new EventEmitter();
  win.webContents = Object.assign(new EventEmitter(), {
    throttling: [], setBackgroundThrottling(on) { this.throttling.push(on); },
    setWindowOpenHandler(fn) { this.open = fn; }, css: [], insertCSS(css) { this.css.push(css); },
  });
  win.gone = false;
  win.isDestroyed = () => win.gone;
  win.destroy = () => { win.gone = true; win.emit('closed'); };
  return win;
}
const prevented = (child, event, url) => { let stopped = false; child.webContents.emit(event, { preventDefault() { stopped = true; } }, url); return stopped; };

test('a popped-out window opens nothing, stays on its page, and goes with the main window', () => {
  const main = fakeWindow(), child = fakeWindow(), second = fakeWindow(), login = fakeWindow();
  watchPopouts(main, { port: PORT, throttled: true, css: 'x' });
  main.webContents.emit('did-create-window', login, { url: 'https://auth.example.org/login/oauth/authorize' });
  assert.equal(login.webContents.open, undefined, 'the login popup is left alone');
  main.webContents.emit('did-create-window', child, { url: PAGE });
  main.webContents.emit('did-create-window', second, { url: PAGE });
  assert.deepEqual(child.webContents.open({ url: PAGE }), { action: 'deny' });
  for (const event of ['will-navigate', 'will-redirect']) {
    assert.equal(prevented(child, event, 'https://evil.com/'), true);
    assert.equal(prevented(child, event, `http://localhost:${PORT}/`), true);
    assert.equal(prevented(child, event, PAGE), false);
  }
  child.webContents.emit('did-finish-load');
  assert.deepEqual(child.webContents.css, ['x']);
  child.destroy();
  assert.deepEqual(main.webContents.throttling, [false, false], 'one is still open: the main page draws on');
  main.gone = true;
  main.emit('closed');
  assert.equal(second.gone, true);
  assert.equal(login.gone, false);
});

test('a window is handed on with its frame name', () => {
  const main = fakeWindow(), child = fakeWindow(), opened = [];
  watchPopouts(main, { port: PORT, throttled: true, css: '', onOpen: (...args) => opened.push(args) });
  main.webContents.emit('did-create-window', fakeWindow(), { url: 'https://auth.example.org/', frameName: 'login' });
  main.webContents.emit('did-create-window', child, { url: PAGE, frameName: '1-4' });
  assert.deepEqual(opened, [['1-4', child]]);
});

test('the main window may rest again once the last one is closed, unless it is the radio', () => {
  for (const [throttled, calls] of [[true, [false, true]], [false, [false]]]) {
    const main = fakeWindow(), child = fakeWindow();
    watchPopouts(main, { port: PORT, throttled, css: '' });
    main.webContents.emit('did-create-window', child, { url: PAGE });
    child.destroy();
    assert.deepEqual(main.webContents.throttling, calls);
  }
});

test('main.js opens a popout only through the gate, and the page and the module are shipped', () => {
  const main = fs.readFileSync(path.join(__dirname, '..', 'main.js'), 'utf8');
  assert.match(main, /if \(isPopoutUrl\(url, config\.wsPort\)\) return \{ action: 'allow', overrideBrowserWindowOptions: popoutWindowOptions\(features, screenAreas\(\)\) \};/);
  assert.match(main, /watchPopouts\(win, /);
  assert.equal((main.match(/action: 'allow'/g) || []).length, 2, 'the login popup and the popout');
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'app', 'public', 'popout.html')));
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
  assert.ok(pkg.build.files.includes('popout-window.js'));
});
