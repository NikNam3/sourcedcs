'use strict';
import { sendToSync } from './sync.js';
import { IFF_COLOURS } from './colours.js';

// ── IFF state constants ────────────────────────────────────────────────────
// Keep this list byte-identical to crc-sync/src/surveillance/iff.js's IFF_STATES
// — this copy gates setIffOverride() below before a declare mutation is even
// sent to crc-sync, so adding a state on only one side either gets rejected
// here before it reaches the server, or accepted server-side but never
// reachable from this UI.

const IFF_STATES = ['friendly', 'neutral', 'bogey', 'bandit', 'hostile'];

// ── User coalition ────────────────────────────────────────────────────────
// 3 = BLUE (default), 2 = RED. A local display preference (which side's
// bullseye the airport panel uses) — it drives nothing about the picture,
// which crc-sync resolves from one squadron-wide coalition
// (CRCSYNC_COALITION on the server).

let userCoalition = 3;

export function loadUserCoalition() {
  try {
    const v = parseInt(localStorage.getItem('crc-desktop-user-coalition'), 10);
    if (v === 2 || v === 3) userCoalition = v;
  } catch (_) {}
}

function saveUserCoalition() {
  localStorage.setItem('crc-desktop-user-coalition', String(userCoalition));
}

export function toggleUserCoalition() {
  userCoalition = userCoalition === 3 ? 2 : 3;
  saveUserCoalition();
}

export function getUserCoalition() { return userCoalition; }

// ── IFF declarations ───────────────────────────────────────────────────────
// Shared by every controller: a declaration is a mutation to crc-sync
// (its collab-store.js), sent via sync.js's sendToSync.

export function setIffOverride(id, state) {
  if (!IFF_STATES.includes(state)) return;
  sendToSync({ type: 'declare', trackId: String(id), state });
}

export function clearIffOverride(id) {
  sendToSync({ type: 'clearDeclare', trackId: String(id) });
}

// ── Effective IFF state ─────────────────────────────────────────────────────
// crc-sync resolves this server-side (auto classification + declaration
// override merged) and attaches it to each contact as `iffState` — see
// crc-sync/src/surveillance/iff.js.

export function getIff(track) {
  return (track && track.iffState) || 'neutral';
}

export const iffColor = (state) => IFF_COLOURS[state] ?? IFF_COLOURS.neutral;
