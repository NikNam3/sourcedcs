'use strict';

// What is picked on the sign-on map and what is asked for, and sending it. Nothing goes to the server before submitPicks but
// the question whether sectors may be held together (`efsp-position-draft`), whose answer decides (crc-sync
// positions/position-ask-wire.js). The map and the column redraw on the `signOn` topic.

import { airspaceAreas } from '../airspace/airspace-store.js';
import { heldByOtherText } from '../efsp/combination-rules.js';
import { markEfspChanged } from '../efsp/efsp-change-bus.js';
import { getAllEfspPositions, getEfspPosition, getEfspSelf, positionLetters } from '../efsp/efsp-state.js';
import { getSignedOnPositions, sendEfspSetPositions, sendForAnswer } from '../efsp/efsp-ws.js';
import { combinesNeighbours, facilityIds, facilityTopology } from '../efsp/facility-topology.js';
import { refusalWords } from '../flight/refusal-words.js';
import { missionData } from '../../picture.js';
import { asksByMe } from './asks-state.js';
import { changesOf, placesOf, startDraft, toggle } from './model.js';

const LAST_KEY = 'crc-desktop-last-positions';

let draft = {};          // facilityId -> [positionId]
let asked = new Set();   // held Positions to ask for, or asked for
let watched = new Set(); // held Positions picked all the same: Observer there
let answers = {};        // facilityId -> the server's { addable, droppable } for its picks
let base = {};           // what was signed on at the last look
let basedAsks = new Set();
let focus = null;        // the place shown in the column
let line = '';           // why something was not taken
const turns = {};        // facilityId -> the number of the last question

const selfId = () => getEfspSelf()?.controllerId ?? null;
export const holderOf = (positionId) => heldByOtherText(getEfspPosition(positionId), selfId());
export const picked = () => ({ draft, asked, answers, holderOf, watched });
export const focused = () => focus;
export const pickLine = () => line;
export const setFocus = (place) => { focus = place && { facilityId: place.facilityId, id: place.id }; markEfspChanged('signOn'); };
export const places = () => placesOf({ topology: facilityTopology(), letters: positionLetters(), areas: airspaceAreas(), airports: missionData?.airports ?? [] });
export const signedOnNow = () => Object.fromEntries(facilityIds().map(f => [f, getSignedOnPositions(f)]).filter(([, ids]) => ids.length));
const flat = (picks) => Object.values(picks).flat();

/** Asks the server about `wanted`; a refusal leaves the picks as they were. */
async function settle(facilityId, wanted, { trim = false } = {}) {
  if (!combinesNeighbours(facilityId)) { draft = { ...draft, [facilityId]: wanted }; return; }
  const before = draft[facilityId] ?? [];
  const turn = turns[facilityId] = (turns[facilityId] ?? 0) + 1;
  if (!trim) draft = { ...draft, [facilityId]: wanted };
  const answer = await sendForAnswer({ version: 1, type: 'efsp-position-draft', facilityId, positions: wanted, trim });
  if (turns[facilityId] !== turn) return; // a later click asked again
  if (answer.ok) {
    draft = { ...draft, [facilityId]: answer.positions };
    answers = { ...answers, [facilityId]: { addable: answer.addable, droppable: answer.droppable } };
  } else {
    line = refusalWords(answer.refusal);
    draft = { ...draft, [facilityId]: before };
    if (!trim) settle(facilityId, before, { trim: true }); // once: with the connection down every question is refused
  }
  markEfspChanged('signOn');
}

/** A click on Positions of one Facility: free ones are taken or left; held ones, when there are no others, asked for. */
export function pick(facilityId, positions) {
  line = '';
  const now = draft[facilityId] ?? [];
  const free = positions.filter(p => now.includes(p) || !holderOf(p));
  if (free.length) {
    const next = toggle(now, free, answers[facilityId] ?? null);
    if (next !== now) settle(facilityId, next);
  } else {
    const all = positions.every(p => asked.has(p));
    asked = new Set(all ? [...asked].filter(p => !positions.includes(p)) : [...asked, ...positions]);
  }
  markEfspChanged('signOn');
}

/** Picks a held Position without asking for it: Observer there, until its Primary leaves. */
export function watch(facilityId, positionId) {
  line = '';
  const now = draft[facilityId] ?? [];
  watched = new Set([...watched, positionId]);
  asked.delete(positionId);
  settle(facilityId, now.includes(positionId) ? now.filter(p => p !== positionId) : [...now, positionId]);
  markEfspChanged('signOn');
}

/** In place of the Facility's picks: of `positions` the free ones, as far as they hang together. */
export function pickOnly(facilityId, positions) {
  line = '';
  return settle(facilityId, positions.filter(p => !holderOf(p)), { trim: true });
}

export function clearPicks() {
  line = '';
  asked = new Set();
  for (const f of Object.keys(draft)) settle(f, []);
  markEfspChanged('signOn');
}

/** Back to what is signed on. */
export function resetPicks() {
  line = '';
  watched = new Set();
  base = signedOnNow();
  basedAsks = new Set(asksByMe().flatMap(a => a.positions));
  asked = new Set(basedAsks);
  draft = structuredClone(base);
  for (const f of facilityIds()) if (combinesNeighbours(f)) settle(f, draft[f] ?? [], { trim: true });
  markEfspChanged('signOn');
}

/** The last session's Positions, picked again. */
export function pickLast() {
  resetPicks();
  let last = null;
  try { last = JSON.parse(localStorage.getItem(LAST_KEY)); } catch { /* none kept */ }
  for (const [f, ids] of Object.entries(startDraft(last, getAllEfspPositions(), selfId()))) settle(f, ids, { trim: true });
  markEfspChanged('signOn');
}

const askedAt = (set) => Object.fromEntries(facilityIds().map(f => [f, [...set].filter(p => getEfspPosition(p)?.facilityId === f)]).filter(([, ids]) => ids.length));

/** `{ positions, asks }`: what SIGN ON or CHANGE would send, a list of `{ facilityId, signedOn }` each. */
export const pendingChanges = () => ({ positions: changesOf(signedOnNow(), draft), asks: changesOf(askedAt(basedAsks), askedAt(asked)) });

/** Sends it. @returns {string[]} the Positions taken now */
export function submitPicks() {
  const { positions, asks } = pendingChanges();
  const had = flat(signedOnNow());
  try { if (flat(draft).length) localStorage.setItem(LAST_KEY, JSON.stringify(draft)); } catch { /* not kept */ }
  for (const { facilityId, signedOn } of positions) sendEfspSetPositions(facilityId, signedOn);
  for (const { facilityId, signedOn } of asks) {
    sendForAnswer({ version: 1, type: 'efsp-position-ask', facilityId, positions: signedOn }).then((answer) => {
      if (answer.ok) return;
      line = refusalWords(answer.refusal);
      asked = new Set(basedAsks);
      markEfspChanged('signOn');
    });
  }
  base = structuredClone(draft);
  markEfspChanged('signOn');
  return flat(draft).filter(p => !had.includes(p));
}

/** Somebody signed on or off, or gave a Position: the picks follow, and what was picked here meanwhile stays picked. */
export function followStaffing() {
  const now = signedOnNow();
  for (const f of new Set([...Object.keys(now), ...Object.keys(base), ...Object.keys(draft)])) {
    const [was, is, mine] = [base[f] ?? [], now[f] ?? [], draft[f] ?? []];
    const kept = mine.filter(p => (is.includes(p) || !was.includes(p)) && (is.includes(p) || watched.has(p) || !holderOf(p)));
    const next = [...kept, ...is.filter(p => !was.includes(p) && !kept.includes(p))];
    if (next.length !== mine.length || next.some(p => !mine.includes(p))) settle(f, next, { trim: true });
  }
  base = now;
  asked = new Set([...asked].filter(p => holderOf(p)));
}

/** The server's asks moved: one that is over is no longer asked for. */
export function followAsks() {
  const now = new Set(asksByMe().flatMap(a => a.positions));
  asked = new Set([...[...asked].filter(p => now.has(p) || !basedAsks.has(p)), ...now]);
  basedAsks = now;
}
