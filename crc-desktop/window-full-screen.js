'use strict';

// Full screen of the main window and the popped-out ones, by the page's buttons (app/public/js/full-screen.js) or F11, which Electron's own
// menu has. Only the main page asks, and it names a window: '' is its own, a popped-out one goes by its frame name.

const MAIN = '';

/** @param {object} main the main BrowserWindow @param {object} ipcMain */
function watchFullScreen(main, ipcMain) {
  const windows = new Map();
  const tell = (name, on) => { if (!main.isDestroyed()) main.webContents.send('full-screen', name, on); };

  function add(name, win) {
    windows.set(name, win);
    win.on('enter-full-screen', () => tell(name, true));
    win.on('leave-full-screen', () => tell(name, false));
    win.on('closed', () => { if (windows.get(name) !== win) return; windows.delete(name); tell(name, false); });
  }

  const set = (event, name, on) => {
    const win = event.sender === main.webContents && windows.get(name);
    if (!win || win.isDestroyed()) return;
    if (win.isFullScreen() === (on === true)) tell(name, on === true); // no event comes: a page loaded anew learns it here
    else win.setFullScreen(on === true);
  };
  ipcMain.on('full-screen-set', set);
  windows.set(MAIN, main);
  main.on('enter-full-screen', () => tell(MAIN, true));
  main.on('leave-full-screen', () => tell(MAIN, false));
  main.on('closed', () => ipcMain.removeListener('full-screen-set', set));
  return { add };
}

module.exports = { watchFullScreen };
