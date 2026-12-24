/* A map moved to another window hears the end of a drag there and takes that window's pixel ratio (maps/map-windows.js). */
import './helpers/client-env.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { followWindow } from '../app/public/js/maps/map-windows.js';

const target = () => { const on = new Map(); return { on, addEventListener: (t, f) => on.set(t, f), removeEventListener: (t) => on.delete(t) }; };
const windowAt = (ratio) => { const win = { ...target(), devicePixelRatio: ratio }; win.document = { ...target(), defaultView: win }; return win; };

test('there and back again', () => {
  const calls = [];
  const container = { isConnected: true, ownerDocument: { defaultView: window } };
  const map = { getContainer: () => container, resize: () => calls.push('resize'), setPixelRatio: (r) => calls.push(r), triggerRepaint() {},
    handlers: { handleEvent() {}, handleWindowEvent() {} } };
  const follow = followWindow(map);
  follow();
  const win = windowAt(1.5);
  container.ownerDocument = win.document;
  follow();
  follow();
  assert.deepEqual([...win.document.on.keys()], ['mousemove', 'mouseup']);
  assert.equal(win.on.get('blur'), map.handlers.handleEvent);
  container.isConnected = false;
  follow();
  Object.assign(container, { isConnected: true, ownerDocument: { defaultView: window } });
  follow();
  assert.equal(win.document.on.size + win.on.size, 0);
  assert.deepEqual(calls, ['resize', 1.5, 'resize', null]);
});
