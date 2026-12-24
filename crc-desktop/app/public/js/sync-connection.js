'use strict';
import { escapeHtml } from './html-escape.js';

// crc-sync's connection settings (URL, Casdoor endpoint, client ID): the stored overrides and their widget. A leaf beside
// sync.js, which applies them and owns the login and the /feed socket.

// ── Connection settings (URL / Casdoor endpoint / client ID) ──────────────
// config.json (read at Electron startup, exposed via /js/config.js as
// CRCSYNC_URL/CASDOOR_ENDPOINT/CASDOOR_CLIENT_ID) provides the defaults.
// A squadron member can override any of them from the widget below without
// touching config.json — stored in localStorage, reapplied on every launch.

const CONN_OVERRIDE_KEYS = {
  crcSyncUrl:      'crc-desktop-conn-crc-sync-url',
  casdoorEndpoint: 'crc-desktop-conn-casdoor-endpoint',
  casdoorClientId: 'crc-desktop-conn-casdoor-client-id',
};

function getConnOverrides() {
  const out = {};
  for (const [field, key] of Object.entries(CONN_OVERRIDE_KEYS)) {
    try {
      const v = localStorage.getItem(key);
      if (v) out[field] = v;
    } catch (_) {}
  }
  return out;
}

/** @returns {{ crcSyncUrl: string, casdoorEndpoint: string, casdoorClientId: string }} what the client connects with */
export function effectiveConnection() {
  const overrides = getConnOverrides();
  return {
    crcSyncUrl:      overrides.crcSyncUrl      || (typeof CRCSYNC_URL      !== 'undefined' ? CRCSYNC_URL      : 'wss://asacs.sourcedcs.page'),
    casdoorEndpoint: overrides.casdoorEndpoint || (typeof CASDOOR_ENDPOINT  !== 'undefined' ? CASDOOR_ENDPOINT  : ''),
    casdoorClientId: overrides.casdoorClientId || (typeof CASDOOR_CLIENT_ID !== 'undefined' ? CASDOOR_CLIENT_ID : ''),
  };
}

// Applies any stored overrides to the in-page globals (so the rest of this
// file just reads CRCSYNC_URL/CASDOOR_* as usual) and pushes them to the
// local server so its crc-sync proxies (ws-ticket, srs-clients, ...) stay
// consistent with what the renderer is actually using. Runs once at load.
export async function applyConnOverrides() {
  const eff = effectiveConnection();
  CRCSYNC_URL      = eff.crcSyncUrl;
  CASDOOR_ENDPOINT   = eff.casdoorEndpoint;
  CASDOOR_CLIENT_ID  = eff.casdoorClientId;
  try {
    await fetch('/api/sync-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(eff),
    });
  } catch (_) { /* local server not up yet or unreachable — proxies will just use their own defaults */ }
}

// ── Connection settings widget ──────────────────────────────────────────
// From the login gate, when there's nothing to connect to yet. Once signed in it is the settings' SERVER tab
// (panels/settings/server-tab.js), which saves by the same two functions.

/** Back to config.json's values. */
export function resetConnection() {
  for (const key of Object.values(CONN_OVERRIDE_KEYS)) {
    try { localStorage.removeItem(key); } catch (_) {}
  }
  window.location.reload();
}

/**
 * Saves what was typed and loads the client again: every other piece of code (the WebSocket, the login popup, the proxies)
 * re-reads the new values from scratch.
 * @returns {string|undefined} what is wrong with it; then nothing is saved
 */
export function saveConnection(typed) {
  const conn = Object.fromEntries(Object.keys(CONN_OVERRIDE_KEYS).map(field => [field, typed[field].trim()]));
  if (!/^wss?:\/\/.+/.test(conn.crcSyncUrl)) return 'The CRC server must start with ws:// or wss://';
  if (conn.casdoorEndpoint && !/^https?:\/\/.+/.test(conn.casdoorEndpoint)) return 'The login must start with http:// or https://';
  try { for (const [field, key] of Object.entries(CONN_OVERRIDE_KEYS)) localStorage.setItem(key, conn[field]); } catch (_) {}
  window.location.reload();
}

function _connFieldRow(label, id, value) {
  return `<label style="display:flex;flex-direction:column;gap:4px;font-size:10px;letter-spacing:1px;">
    ${escapeHtml(label)}
    <input id="${escapeHtml(id)}" value="${escapeHtml(value)}" style="background:#14191d;color:#d8e0e6;
      border:1px solid #4a5560;padding:7px 8px;font-family:inherit;font-size:12px;letter-spacing:0.5px;border-radius:2px;">
  </label>`;
}

export function showConnWidget() {
  if (document.getElementById('crc-conn-widget')) return;
  const eff = effectiveConnection();

  const el = document.createElement('div');
  el.id = 'crc-conn-widget';
  el.style.cssText = 'position:fixed;inset:0;background:rgba(8,10,12,0.75);display:flex;' +
    'align-items:center;justify-content:center;z-index:100000;font-family:"Courier New",monospace;';
  el.innerHTML = `
    <div style="background:#14191d;border:1px solid #4a5560;padding:22px;width:340px;
      display:flex;flex-direction:column;gap:14px;color:#d8e0e6;">
      <div style="font-size:13px;letter-spacing:3px;color:#d8e0e6;">CONNECTION SETTINGS</div>
      ${_connFieldRow('CRC-SYNC URL (wss://…)', 'conn-url', eff.crcSyncUrl)}
      ${_connFieldRow('CASDOOR ENDPOINT (https://…)', 'conn-casdoor-endpoint', eff.casdoorEndpoint)}
      ${_connFieldRow('CASDOOR CLIENT ID', 'conn-casdoor-client', eff.casdoorClientId)}
      <div id="conn-err" style="font-size:10px;color:#ff5555;display:none;"></div>
      <div style="display:flex;gap:8px;justify-content:space-between;margin-top:4px;">
        <button id="conn-reset" style="padding:8px 14px;background:transparent;color:#8c9aa6;
          border:1px solid #4a5560;cursor:pointer;font-family:inherit;font-size:10px;letter-spacing:1px;">RESET DEFAULTS</button>
        <div style="display:flex;gap:8px;">
          <button id="conn-cancel" style="padding:8px 14px;background:transparent;color:#b8c4cd;
            border:1px solid #4a5560;cursor:pointer;font-family:inherit;font-size:10px;letter-spacing:1px;">CANCEL</button>
          <button id="conn-save" style="padding:8px 14px;background:#2b353e;color:#d8e0e6;
            border:1px solid #4a5560;cursor:pointer;font-family:inherit;font-size:10px;letter-spacing:1px;">SAVE &amp; RECONNECT</button>
        </div>
      </div>
    </div>`;
  document.body.appendChild(el);

  const $err = document.getElementById('conn-err');
  const showErr = (msg) => { $err.textContent = msg; $err.style.display = ''; };

  document.getElementById('conn-cancel').addEventListener('click', () => el.remove());
  el.addEventListener('click', (e) => { if (e.target === el) el.remove(); });

  document.getElementById('conn-reset').addEventListener('click', resetConnection);
  document.getElementById('conn-save').addEventListener('click', () => {
    const typed = (id) => document.getElementById(id).value;
    const wrong = saveConnection({ crcSyncUrl: typed('conn-url'), casdoorEndpoint: typed('conn-casdoor-endpoint'), casdoorClientId: typed('conn-casdoor-client') });
    if (wrong) showErr(wrong);
  });
}
