'use strict';

// Which Rack of a Bay a CreateStrip / MoveStrip / TransferStrip names (human ruling 2026-12-03). The client never names a
// Rack id of its own: since slice 6 the server refuses a Rack the Bay lacks. The Bay descriptor (the snapshot's, with
// `rackIds`) answers:
//   1. `context` when it is one of the Bay's Racks (the Rack the Strip was dropped on, the Rack header clicked);
//   2. else the Bay's only Rack;
//   3. else a refusal naming the choice: never the first of several. A leaf module: it imports nothing.

/**
 * @param {{bayId?: string, rackIds?: string[]}|null} bay
 * @param {string|null} [context] the Rack the UI names, if any
 * @returns {{rackId: string}|{refused: string, choices: string[]}}
 */
export function pickRack(bay, context = null) {
  const choices = bay && Array.isArray(bay.rackIds) ? bay.rackIds.filter(r => typeof r === 'string' && r) : [];
  if (context && choices.includes(context)) return { rackId: context };
  if (choices.length === 1) return { rackId: choices[0] };
  const name = (bay && bay.bayId) || 'that Bay';
  if (!choices.length) return { refused: `${name} has no Rack`, choices };
  return { refused: `${name} has Racks ${choices.join(', ')}: drop the Strip on one of them`, choices };
}

/**
 * The Rack a drop on a Bay or Position tab names (human ruling 2026-12-03, option b). A tab is no Rack: the Bay's only
 * Rack; else, on a Bay the server places by rule (crc-sync board/rule-rack.js: an SFA frequency Bay by the flight's
 * frequency, a Bay of runway Racks by the runway the flight data names or the active one), `byRule` and the op names
 * no Rack, so the server places it or refuses and says why; else pickRack's refusal.
 * @param {{bayId?: string, rackIds?: string[], view?: string}|null} bay
 * @param {Set<string>} runwayRackIds the Racks the Bay's Facility's runway status maps to a runway end
 * @returns {{rackId: string}|{byRule: true}|{refused: string, choices: string[]}}
 */
export function tabDropRack(bay, runwayRackIds) {
  const picked = pickRack(bay);
  if (picked.rackId || !picked.choices.length) return picked;
  if (bay.view === 'sfa-freqs' || picked.choices.some(r => runwayRackIds.has(r))) return { byRule: true };
  return picked;
}
