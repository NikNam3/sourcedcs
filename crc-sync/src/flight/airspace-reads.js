'use strict';

// What the permission to enter an airspace depends on (docs/wip/DES-AIRSPACE.md §3.3): shared by its grammar, which picks the
// block, its relation, which checks it, and its writer rule. A Level is `{ lo, hi }` in hundreds of feet, one altitude being
// both. `area` is lookups.airspace(id)'s answer.

const { refuse } = require('./refusal.js');

const fits = (level, block) => block.lo <= level.lo && level.hi <= block.hi;
const isBlock = (level, block) => block.lo === level.lo && level.hi === block.hi;

const hotText = (area) => (area.hot.length > 0 ? `${area.id} is hot ${area.hot.map(h => h.text).join(' and ')}` : `${area.id} is cold`);
const cold = (area) => refuse('AIRSPACE_COLD', { detail: hotText(area) });

/** Why a flight under `rules` needs or gets no permission for `area`, or null. A Class B clearance is VFR's: an IFR one covers it (7-9-2). */
function entryProblem(area, rules) {
  if (typeof area.rule === 'object') return refuse('NO_PERMISSION_NEEDED', { detail: area.rule.none });
  return area.rule === 'CLASS_B' && rules === 'IFR' ? refuse('NO_PERMISSION_NEEDED', { detail: 'IFR, cleared already' }) : null;
}

/**
 * The Positions that let a flight into an airspace by its entry rule (H302, H306): a block's using and controlling Position (14 CFR
 * 73.13, 73.15 (c), 73.17), a prohibited area's using one alone (73.83), whichever the area names; null where the rule is a clearance
 * (Class B, an IR route: the flight's controller) or no permission exists. `area` has `usingPositionId` and `controllingPositionId`.
 */
function agenciesOf(rule, area) {
  if (rule === 'BLOCK') return [...new Set([area.usingPositionId, area.controllingPositionId].filter(Boolean))];
  return rule === 'PROHIBITED' ? [area.usingPositionId].filter(Boolean) : null;
}

/** A block as it is typed behind ENT: `160B250`. */
const blockWord = ({ lo, hi }) => [lo, hi].map(n => String(n).padStart(3, '0')).join('B');

/** The permissions of `flightId` in force, each as `{ relation, airspaceId }`. */
function entriesOf(world, flightId) {
  return Object.values(world.relations)
    .filter(r => r.kind === 'airspaceEntry' && r.state === 'GRANTED' && r.parties.some(p => p.flightId === flightId))
    .map(relation => ({ relation, airspaceId: airspaceOf(relation) }));
}

const airspaceOf = (relation) => relation.parties.find(p => p.airspaceId !== undefined)?.airspaceId ?? null;

module.exports = { fits, isBlock, blockWord, cold, entryProblem, entriesOf, airspaceOf, agenciesOf };
