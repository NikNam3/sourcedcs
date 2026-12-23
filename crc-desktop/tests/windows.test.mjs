/* What a panel hears and finds when it stands in a popped-out window (windows.js). Two small fake windows; no DOM. */
import './helpers/client-env.mjs';
import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { freshGraph } from './helpers/fresh-graph.mjs';

function fakeTarget() {
  const on = [];
  return {
    addEventListener: (type, fn, options) => on.push({ type, fn, options }),
    removeEventListener(type, fn) { const i = on.findIndex(l => l.type === type && l.fn === fn); if (i >= 0) on.splice(i, 1); },
    fire: (type) => on.filter(l => l.type === type).forEach(l => l.fn({ type })),
    count: () => on.length,
  };
}
function fakeDocument(ids = {}) {
  const doc = Object.assign(fakeTarget(), {
    ids, focused: false, hidden: false, activeElement: null, hasFocus() { return this.focused; }, getElementById: (id) => ids[id] ?? null,
    querySelectorAll: () => Object.values(ids),
  });
  doc.body = { className: '', append(el) { el.ownerDocument = doc; } };
  return doc;
}
function fakeWindow(ids, at = 0) {
  const win = Object.assign(fakeTarget(), { document: fakeDocument(ids), screenX: at, screenY: 0, outerWidth: 1000, outerHeight: 800, focusCalls: 0, focus() { this.focusCalls += 1; } });
  win.document.defaultView = win;
  return win;
}

let main, mod;
beforeEach(async () => {
  main = fakeWindow({ here: { id: 'here' } });
  Object.assign(globalThis, { document: main.document, window: main });
  mod = await freshGraph().import('windows.js');
});

test('a listener is heard in every window: those open, those to come, and none after it is removed', () => {
  const heard = [];
  const fn = () => heard.push(1);
  const early = fakeWindow({}), late = fakeWindow({});
  mod.windowOpened(early);
  mod.everyDocument.addEventListener('keydown', fn, true);
  mod.windowOpened(late);
  for (const w of [main, early, late]) w.document.fire('keydown');
  assert.equal(heard.length, 3);
  mod.everyDocument.removeEventListener('keydown', fn, true);
  for (const w of [main, early, late]) w.document.fire('keydown');
  assert.equal(heard.length, 3);
  mod.windowOpened(fakeWindow({}));
  assert.equal(late.document.count(), 0);
});

test('a window that closed is heard no more, and what stood open in it is told', () => {
  const win = fakeWindow({});
  let blurred = 0;
  const closed = [];
  mod.everyWindow.addEventListener('blur', () => { blurred += 1; });
  mod.onWindowClosing((w) => closed.push(w));
  mod.windowOpened(win);
  win.fire('blur');
  mod.windowClosing(win);
  mod.windowClosing(win);
  win.fire('blur');
  assert.equal(blurred, 1);
  assert.deepEqual(closed, [win]);
});

test('an id, the keyboard and "hidden" are looked for in every window', () => {
  const field = { tagName: 'INPUT' };
  const win = fakeWindow({ there: { id: 'there' } });
  mod.windowOpened(win);
  assert.equal(mod.everyDocument.getElementById('here').id, 'here');
  assert.equal(mod.everyDocument.getElementById('there').id, 'there');
  assert.equal(mod.everyDocument.getElementById('nowhere'), null);
  assert.equal(mod.everyDocument.querySelectorAll('*').length, 2);
  Object.assign(win.document, { focused: true, activeElement: field });
  assert.equal(mod.everyDocument.activeElement, field);
  main.document.hidden = true;
  assert.equal(mod.everyDocument.hidden, false);
  win.document.hidden = true;
  assert.equal(mod.everyDocument.hidden, true);
});

test('a shared element goes to the window it is shown in and comes home when that closes', () => {
  const win = fakeWindow({});
  mod.windowOpened(win);
  const readout = { ownerDocument: main.document };
  mod.placeInWindowOf(readout, { ownerDocument: win.document });
  assert.equal(readout.ownerDocument, win.document);
  mod.windowClosing(win);
  assert.equal(readout.ownerDocument, main.document);
});

test('the keyboard goes to another window only where that window covers nothing', () => {
  for (const [at, calls] of [[1000, 1], [500, 0]]) {
    const win = fakeWindow({}, at);
    mod.windowOpened(win);
    win.document.focused = true;
    main.focusCalls = 0;
    let focused = 0;
    mod.focusAcross({ ownerDocument: main.document, isConnected: true, focus() { focused += 1; } });
    assert.deepEqual([main.focusCalls, focused], [calls, 1]);
    mod.windowClosing(win);
  }
  mod.focusAcross(null);
});

test('the theme and the coverage note are on the new window\'s body', () => {
  main.document.body.className = 'light no-radar';
  const win = fakeWindow({});
  mod.windowOpened(win);
  assert.equal(win.document.body.className, 'light no-radar');
});
