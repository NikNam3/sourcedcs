'use strict';

const { app, BrowserWindow, dialog, ipcMain, screen, shell } = require('electron');
const { autoUpdater } = require('electron-updater');
const { spawn } = require('child_process');
const http = require('http');
const path = require('path');
const fs   = require('fs');

const config = require('./config.json');
const { createExternalLinkGate, isCasdoorLoginUrl, isLocalAppUrl, CASDOOR_POPUP_WEB_PREFERENCES } = require('./external-link');
const { isPopoutUrl, popoutWindowOptions, watchPopouts } = require('./popout-window');
const { watchFullScreen } = require('./window-full-screen');
const { writePendingPatchNotes, readAndClearPendingPatchNotes, readLastPatchNotes } = require('./patch-notes');
const { RADIO, launchModePath, resolveLaunchMode, windowFor, switchLaunchMode } = require('./launch-mode');

// One copy at a time (decisions S-RO-1 RO5): a second one would lose port 3100 yet open a window that fights the first
// over /srs. It only brings the running window forward; its mode flags are ignored, the mode is chosen by button.
const isFirstInstance = app.requestSingleInstanceLock();
if (!isFirstInstance) app.quit();
app.on('second-instance', () => {
    if (!win || win.isDestroyed()) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
});

let nodeProc = null;
let win      = null;

const NO_OUTLINE = '* { outline: none !important; }';
const screenAreas = () => [screen.getPrimaryDisplay(), ...screen.getAllDisplays()].map(d => d.workArea);

// ── App lifecycle ─────────────────────────────────────────────────────────

app.on('ready', async () => {
    if (!isFirstInstance) return;
    console.log(`[crc] CRC v${app.getVersion()} starting (${process.platform})`);

    const patchNotesPath     = path.join(app.getPath('userData'), 'pending-patch-notes.json');
    // Unlike patchNotesPath above (cleared the moment it's shown, at most once
    // per update), this copy persists indefinitely so a "what's new" button
    // in the UI can re-show the last update's notes on demand — see
    // patch-notes.js's readLastPatchNotes.
    const lastPatchNotesPath = path.join(app.getPath('userData'), 'last-patch-notes.json');

    // Full CRC or the radio alone (docs/adr/0161 §1).
    const launchMode  = resolveLaunchMode(launchModePath(app.getPath('userData')), process.argv);
    const launchWin   = windowFor(launchMode);

    // set env vars that server.js reads
    // DCS_GRPC_*/SRS_HOST/SRS_PORT are gone — crc-sync is now the sole
    // gRPC/SRS-transponder client (see crc-sync/server.js); this local
    // server only proxies a handful of on-demand RPCs to it.
    process.env.CRCSYNC_URL       = config.crcSyncUrl || 'wss://asacs.sourcedcs.page';
    process.env.CASDOOR_CLIENT_ID  = config.casdoorClientId || '';
    process.env.CASDOOR_ENDPOINT   = config.casdoorEndpoint || '';
    process.env.WS_PORT            = String(config.wsPort);
    // The SRS client (app/srs/, docs/adr/0158) reads config.json's srsHost/srsPort. A `radioClient` key left in an
    // old config.json is not read: the built-in radio is the only one (docs/adr/0173).
    process.env.CRC_RADIO_ONLY     = launchMode === RADIO ? '1' : '';
    process.env.CRC_SRS_HOST       = config.srsHost || '';
    process.env.CRC_SRS_PORT       = String(config.srsPort || '');

    const localServer = require('./app/server.js');

    win = new BrowserWindow({
        width:  launchWin.width,
        height: launchWin.height,
        title:  `${launchWin.titlePrefix} v${app.getVersion()}`,
        autoHideMenuBar: true,
        webPreferences: {
            contextIsolation: true,
            nodeIntegration: false,
            sandbox: true,
            preload: path.join(__dirname, 'app', 'preload.js'),
        },
    });
    // Radio-only works from behind other programs: its transmit fuse and RX end are renderer timers (S-RO-1 RO8).
    if (launchMode === RADIO) win.webContents.setBackgroundThrottling(false);
    // The portal finds CRC by its desktop entry; an AppImage installs none (global-ptt/desktop-entry.js).
    try {
        require('./global-ptt/desktop-entry.js').ensureDesktopEntry({
            platform: process.platform, env: process.env, home: app.getPath('home'),
            execPath: process.execPath, appPath: app.getAppPath(), packaged: app.isPackaged,
        });
    } catch (err) { console.warn('[global-ptt] desktop entry not written:', err.message); }
    require('./global-ptt/index.js').attach(win);

    // Dev-only: auto-open DevTools so a renderer-side error (e.g. a
    // SyntaxError from a global-scope naming collision, or a rejected EFSP
    // Mutation) shows up immediately instead of failing with no visible
    // trace. Gated on !app.isPackaged so this never fires in a released
    // build — a real user should never see a DevTools window pop up.
    if (!app.isPackaged) {
        win.webContents.once('did-finish-load', () => win.webContents.openDevTools({ mode: launchMode === RADIO ? 'detach' : 'right' }));
    }

    // Allow the renderer to pop up a Casdoor login window (app/public/js/sync.js
    // calls window.open on the Casdoor authorize URL), and a dock panel into
    // a window of its own (popout-window.js) — everything else stays
    // blocked, matching Electron's secure-by-default posture.
    win.webContents.setWindowOpenHandler(({ url, features }) => {
        // The endpoint is read live from the local server: the connection widget changes it at runtime.
        if (isCasdoorLoginUrl(url, localServer.getSyncConfig().casdoorEndpoint)) {
            return { action: 'allow', overrideBrowserWindowOptions: { width: 480, height: 640, parent: win, modal: true, webPreferences: { ...CASDOOR_POPUP_WEB_PREFERENCES } } };
        }
        if (isPopoutUrl(url, config.wsPort)) return { action: 'allow', overrideBrowserWindowOptions: popoutWindowOptions(features, screenAreas()) };
        // The one link that leaves the app: the update's download page, and only on the origin crc-sync named.
        if (externalLinks.canOpen(url)) shell.openExternal(url);
        return { action: 'deny' };
    });

    const fullScreen = watchFullScreen(win, ipcMain);
    watchPopouts(win, { port: config.wsPort, throttled: launchMode !== RADIO, css: NO_OUTLINE, onOpen: fullScreen.add });

    // The main window never leaves the local server (a redirect or a link would otherwise load a remote page next to the
    // preload bridge); anything else that wants to navigate is dropped, and external pages open only via the gate above.
    win.webContents.on('will-navigate', (event, url) => {
        if (!isLocalAppUrl(url, config.wsPort)) event.preventDefault();
    });
    win.webContents.on('will-redirect', (event, url) => {
        if (!isLocalAppUrl(url, config.wsPort)) event.preventDefault();
    });

    let lastUpdateStatus = { state: 'idle' };
    function sendUpdateStatus(status) {
        lastUpdateStatus = status;
        updateInFlight = status.state === 'checking' || status.state === 'downloading';
        if (win && !win.isDestroyed()) win.webContents.send('update-status', status);
    }

    win.webContents.on('did-finish-load', () => {
        win.webContents.insertCSS(NO_OUTLINE);
        // Replay current status so a renderer that attaches its listener
        // after checkForUpdates() already fired (or after a page reload)
        // doesn't miss whatever state we're already in.
        sendUpdateStatus(lastUpdateStatus);
    });

    win.loadURL(`http://localhost:${config.wsPort}${launchWin.page}`);
    win.on('closed', () => { win = null; });

    // ── "What's new" — shown once, on the first launch after an autoupdate
    // actually lands (see patch-notes.js for why this can't happen at
    // download time: the process that downloaded the update isn't the one
    // running the new version).
    try {
        const pendingPatchNotes = readAndClearPendingPatchNotes(patchNotesPath, app.getVersion());
        if (pendingPatchNotes) {
            dialog.showMessageBox(win, {
                type: 'info',
                title: `What's New in CRC v${pendingPatchNotes.version}`,
                message: `CRC has been updated to v${pendingPatchNotes.version}.`,
                detail: pendingPatchNotes.notes,
                buttons: ['OK'],
            });
        }
    } catch (err) {
        console.error('[patch-notes] failed to read pending patch notes:', err.message);
    }

    // ── Autoupdate ────────────────────────────────────────────────────────
    // publish config (package.json's build.publish) points electron-updater
    // at sourcedcs-web's generic-provider /downloads endpoint. Errors are
    // swallowed to a console log only — a failed update check must never
    // block using the app.
    autoUpdater.on('error', err => {
        console.error('[autoupdate] error:', err.message);
        sendUpdateStatus({ state: 'idle' });
    });
    autoUpdater.on('checking-for-update', () => sendUpdateStatus({ state: 'checking' }));
    // update-available maps to the same 'checking' UI state rather than its
    // own visual state — download-progress events start firing almost
    // immediately after, so a distinct state here would just be a flash.
    autoUpdater.on('update-available', (info) => sendUpdateStatus({ state: 'checking', version: info.version }));
    autoUpdater.on('update-not-available', () => sendUpdateStatus({ state: 'idle' }));
    autoUpdater.on('download-progress', (progress) => {
        sendUpdateStatus({ state: 'downloading', percent: Math.round(progress.percent) });
    });
    autoUpdater.on('update-downloaded', (info) => {
        sendUpdateStatus({ state: 'ready', version: info.version });
        try {
            writePendingPatchNotes(patchNotesPath, { version: info.version, notes: info.releaseNotes, fromVersion: app.getVersion() });
            writePendingPatchNotes(lastPatchNotesPath, { version: info.version, notes: info.releaseNotes, fromVersion: app.getVersion() });
        } catch (err) {
            console.error('[patch-notes] failed to persist pending patch notes:', err.message);
        }
        dialog.showMessageBox(win, {
            type: 'info',
            title: 'CRC Update Ready',
            message: `A new version (${info.version}) has been downloaded.`,
            detail: 'Restart CRC now to install it, or it will install automatically on next launch.',
            buttons: ['Restart Now', 'Later'],
            defaultId: 0,
            cancelId: 1,
        }).then(({ response }) => {
            if (response === 0) autoUpdater.quitAndInstall();
        });
    });
    // checkForUpdates() rather than checkForUpdatesAndNotify() — the
    // update-downloaded handler above already shows a dialog, no need for
    // electron-updater's own OS-notification on top of it.
    autoUpdater.checkForUpdates().catch(err => console.error('[autoupdate] check failed:', err.message));

});

// Renderer's topbar update dot calls this directly when clicked while in
// the 'ready' state — the click itself is the restart confirmation.
ipcMain.on('update-restart-now', () => autoUpdater.quitAndInstall());

// crc-sync refused this client's wire protocol and the "Update required" overlay asked for the release now (crc-sync
// docs/adr/0103). Idempotent while a check or download is running; unpackaged there is no updater to ask. The outcome
// reaches the overlay through the existing 'update-status' stream, so this only reports whether it started something.
let updateInFlight = false;
ipcMain.handle('update-check-now', async () => {
    if (!app.isPackaged) return { state: 'idle' };
    if (updateInFlight) return { state: 'checking' };
    try {
        await autoUpdater.checkForUpdates();
    } catch (err) {
        console.error('[autoupdate] check failed:', err.message);
        return { state: 'idle' };
    }
    return { state: updateInFlight ? 'checking' : 'idle' };
});
// The renderer reports the download page crc-sync named (the `update-required` frame); only that origin may open.
const externalLinks = createExternalLinkGate();
ipcMain.on('external-link-allow-download', (_event, downloadUrl) => { externalLinks.allowDownload(downloadUrl); });
ipcMain.handle('get-app-version', () => app.getVersion());

// The RADIO ONLY and FULL CRC buttons (docs/adr/0161 §1): store the mode and start again in it.
let switchingMode = false; // each app.relaunch starts one more copy
ipcMain.on('launch-mode-switch', (_event, mode) => {
    if (switchingMode) return;
    switchingMode = switchLaunchMode(mode, {
        filePath: launchModePath(app.getPath('userData')), argv: process.argv, env: process.env, app, autoUpdater, spawn,
        runQuitHandlers: () => app.emit('before-quit'),
    });
});

// Backs the "what's new" button in the topbar — returns { version, notes }
// for the most recent update, or null if none has ever landed on this
// install. Path is only known inside this 'ready' handler's closure, so
// re-derive it the same way rather than hoisting a shared variable.
ipcMain.handle('get-last-patch-notes', () => {
    return readLastPatchNotes(path.join(app.getPath('userData'), 'last-patch-notes.json'));
});

app.on('window-all-closed', () => {
    app.quit();
});

app.on('before-quit', () => {
    require('./global-ptt/index.js').shutdown();
});