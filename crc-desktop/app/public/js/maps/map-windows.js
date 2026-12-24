'use strict';

// A map in the window its panel is in (dock-popouts.js). MapLibre keeps its canvas and its WebGL context when the element is
// moved to another document, but it listens for the end of a drag on the main window's document, takes that window's pixel
// ratio, and its ResizeObserver runs with that window's frames. This gives it what it misses in another window.

/** @returns {() => void} call it whenever the panel may have moved or changed its size */
export function followWindow(map) {
  let at = window; // MapLibre listens here by itself
  let ratio = null;
  let stop = () => {};

  function listen(win) {
    const doc = win.document;
    const { handleEvent, handleWindowEvent } = map.handlers; // as its HandlerManager binds them (3.6.2, the pinned version)
    doc.addEventListener('mousemove', handleWindowEvent, { capture: true });
    doc.addEventListener('mouseup', handleWindowEvent);
    win.addEventListener('blur', handleEvent);
    return () => {
      doc.removeEventListener('mousemove', handleWindowEvent, { capture: true });
      doc.removeEventListener('mouseup', handleWindowEvent);
      win.removeEventListener('blur', handleEvent);
    };
  }

  return function follow() {
    const container = map.getContainer();
    const win = container.isConnected && container.ownerDocument.defaultView;
    if (!win) return; // a tab in the background: its element is in no window
    if (win !== at) {
      stop();
      stop = win === window ? () => {} : listen(win);
      at = win;
    }
    const now = win === window ? null : win.devicePixelRatio;
    if (now !== ratio) { ratio = now; map.setPixelRatio(now); } else map.resize();
    map.triggerRepaint();
  };
}
