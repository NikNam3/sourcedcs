'use strict';

// Does what a typed line means (STATE-MODEL-PLAN-S3 Task 9): selects the strip it names, sends its entry to the strip, the
// place or the airspaces, and says what the line shows next. command-line-view.js has the field and the keys; the meaning is
// command-line-model.js's.

import { areaNamed } from '../airspace/airspace-store.js';
import { sendAirspaceChange } from '../airspace/airspace-ws.js';
import { completeLine, normal, readLine } from './command-line-model.js';
import { flightHats, flightRecord, openRequestsFor, optionsAt } from './flight-store.js';
import { runwayEnds, writersOf } from './head-view.js';
import { refusalWords } from './refusal-words.js';
import { selectStrip, selectedStrip } from './selection.js';
import { checkIn, enter, factByToken, grantRequest, isStale } from './strip-actions.js';
import { sayOnStripLine } from './strip-line.js';
import { bayHats } from './strip-bays.js';
import { sentHere } from './strip-marks.js';
import { askBehind, currentParts, currentWords, refreshWords } from './suggestions.js';

const tokensOf = (id, hat) => Object.values(optionsAt(id, hat) ?? {}).flatMap(o => o.tokens ?? []);

/** The shown strips as the model reads them. */
export function stripsOf(rows) {
  return rows.flatMap(r => r.strips).map(({ id, hat }) => {
    const record = flightRecord(id);
    const mine = record.facts.control.values.holder === hat;
    return { id, hat, callsign: record.callsign, mine, dimmed: !mine };
  });
}

/** The header's runway ends with the words each of their two places takes. */
function runwaysNow() {
  const hats = flightHats();
  return runwayEnds().map(({ end, runway }) => ({ id: end.id,
    subjects: [end, runway].filter(Boolean).map(p => ({ id: p.id, tokens: hats.flatMap(h => tokensOf(p.id, h)) })) }));
}

export function meaningOf(text, rows) {
  const at = selectedStrip();
  const strips = stripsOf(rows);
  return readLine(text, { strips, selected: strips.find(s => s.id === at?.id && s.hat === at.hat) ?? null, words: currentWords(),
    tokens: at ? tokensOf(at.id, at.hat) : [], runways: runwaysNow(), isArea: (word) => areaNamed(word) !== null });
}

/** The words of `text` that end in a space, as the server reads them. */
const finished = (text) => text.slice(0, text.lastIndexOf(' ') + 1).trim();

/** The finished words of a typed line when it is one for the selected strip, else ''. */
export function finishedHere(typed, rows) {
  const text = normal(typed);
  if (!finished(text)) return '';
  const { kind, text: said } = meaningOf(text, rows);
  return kind === 'entry' && said === text.trim() ? finished(text) : '';
}

/** An entry on a place by the hat that may make it; when none may, the server says who does. */
function enterOnPlace(placeId, text) {
  const hats = flightHats();
  const may = writersOf(placeId, hats).find(hat => optionsAt(placeId, hat)[factByToken(placeId, hat, text)]?.writable);
  return enter(may ?? hats[0], placeId, text);
}

async function enterOnStrip(strip, text, seen) {
  const at = selectedStrip();
  const here = at?.id === strip.id && at.hat === strip.hat;
  if (!here) { selectStrip(strip.id, strip.hat); await refreshWords(); await askBehind(finished(text)); }
  return enter(strip.hat, strip.id, completeLine(text, currentParts()), here && seen ? seen : undefined);
}

/** A line about an airspace, its refusal said on the panel's line; the server asks back with whole lines. */
async function runAreaLine(text) {
  const answer = await sendAirspaceChange({ kind: 'line', text });
  sayOnStripLine(answer.ok ? '' : refusalWords(answer.refusal));
  return answer.ok ? { done: true } : { done: false, refused: true, entries: answer.refusal.candidates ?? [] };
}

/**
 * @param {string} text the line
 * @param {object[]} rows the shown rows (strip-rows.js)
 * @param {object|null} seen the selected strip's versions when the line was typed
 * @returns {Promise<{ done: boolean, refused?: boolean, stale?: boolean, entries?: string[], strips?: object[], then?: string }>} done: the
 *   line is used up; refused: it was not taken and stays; stale: because the strip changed after it was typed; entries or strips: what to choose from, `then` entered after it
 */
export async function runLine(text, rows, seen) {
  const line = meaningOf(text, rows);
  if (line.kind === 'none') {
    const said = normal(text).trim();
    if (said) sayOnStripLine(areaNamed(said) ? `${said} what?` : 'no strip selected');
    return { done: false };
  }
  if (line.kind === 'choose') return { done: false, entries: line.entries, strips: line.strips, then: line.text };
  if (line.kind === 'select') { selectStrip(line.strip.id, line.strip.hat); return { done: true }; }
  if (line.kind === 'area') return runAreaLine(line.text);
  const ack = line.kind === 'place' ? await enterOnPlace(line.placeId, line.text) : await enterOnStrip(line.strip, line.text, seen);
  return ack.ok ? { done: true } : { done: false, refused: true, stale: isStale(ack), entries: ack.refusal.entries ?? [] };
}

/** The oldest request this strip's hat is asked, or null. */
const askedOf = ({ id, hat }) => openRequestsFor(id).find(r => r.to === hat) ?? null;

/** Space on an empty line: grant the selected strip's oldest request, else its call-in, else go to who waits longest. */
export function advance(rows) {
  const at = selectedStrip();
  const request = at && askedOf(at);
  if (request) return grantRequest(request.to, request);
  const called = at && sentHere(flightRecord(at.id), bayHats(at.hat));
  if (called) return checkIn(called, at.id);
  const waiting = rows.flatMap(r => r.strips).map(strip => ({ strip, request: askedOf(strip) })).filter(w => w.request)
    .sort((a, b) => a.request.id.localeCompare(b.request.id, 'en', { numeric: true }));
  if (waiting.length > 0) selectStrip(waiting[0].strip.id, waiting[0].strip.hat);
  return null;
}
