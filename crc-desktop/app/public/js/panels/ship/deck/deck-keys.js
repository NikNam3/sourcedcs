'use strict';

// The push buttons of FLIGHT DECK. Each stands always at the same place; one that says nothing for the picked jet, or that this session
// may not say, is off; so are those for cold jets where crc-sync has none (`deckPlan.orders`).

import { html } from '../html.js';
import { keyButton } from '../parts.js';
import { DASH } from '../values.js';
import { startOf } from '../airplan/airplan-model.js';
import { catapultOf } from './deck-model.js';

const SETS = [['LAUNCH', 'Bow clear, cold jets aft, the spots 5 to 8 free for players'], ['RECOVERY', 'Landing area, stern and island clear, cold jets on the bow'], ['BOTH', 'Catapults 1 and 2 and the landing area clear; most jets go below']];
/** Every jet stands as this wants it, or is on its way there: one more press would move nothing. */
const isSetFor = (look, v) => Boolean(look.picture.deck?.isWorked) && look.facts.deckJets.values.setFor === v && look.picture.deck.minutes[v] === 0;
const group = (name, keys) => html`<div class="grp"><i>${name}</i><div>${keys}</div></div>`;
const wide = (key) => keyButton({ ...key, cls: 'w' });

/** The next two launches a jet can be in. */
export const eventsAhead = (look) => [...new Set(look.windows.filter(w => ['LAUNCH', 'BOTH'].includes(w.kind) && w.event !== null).sort((a, b) => startOf(look, a) - startOf(look, b)).map(w => w.event))].slice(0, 2);

export function deckKeys(look, jet, may) {
  const pilot = jet && !jet.isCold ? jet.a : null, isBelow = jet?.state === 'HANGAR', isStill = jet?.isCold && jet.state === 'STANDING', isGoing = Boolean(jet?.isCold && (jet.state === 'TOWED' || jet.queue !== null));
  const canPlan = Boolean(pilot && may('CAT', pilot.id).hat), isWorked = Boolean(look.picture.deck?.isWorked), canWork = isWorked && Boolean(may('TOW').hat), plan = pilot?.facts.launch.values, isListed = ['LISTED', 'UP_AND_READY'].includes(pilot?.facts.launch.state), given = pilot && catapultOf(look, pilot);
  const [events, crew] = [eventsAhead(look), look.facts.deckCrew.state], { first, walkAskedAt, remove } = look.facts.deckFirst.values, isFirst = Boolean(jet) && first.includes(jet.side), isGoingAway = Boolean(pilot) && remove[pilot.unit] !== undefined, isHere = Boolean(pilot) && jet.at !== null;
  const mark = (v, tip) => wide({ a: 'mark', v, text: v, tip, on: jet?.isCold ? jet.mark === v : v === 'DOWN' && plan?.byHand === 'DOWN', off: jet?.isCold ? !canWork : !(v === 'DOWN' && canPlan && isListed) });
  return html`<div class="line">${group('JET', html`<span class="win">${jet ? `${jet.side} ${jet.type}` : ''}</span>`)}
      ${group('EVENT', [0, 1].map(i => keyButton({ a: 'event', v: events[i] ?? '', text: events[i] ?? DASH, tip: 'The launch it belongs to', on: isListed && events[i] !== undefined && events[i] === plan.event, off: !canPlan || !events[i] })))}
      ${group('ORDER', [[-1, '\u25b2', 'Earlier'], [1, '\u25bc', 'Later']].map(([v, text, tip]) => keyButton({ a: 'swap', v, text, tip, off: !canPlan || !isListed })))}
      ${group('CAT', look.catapults.map(c => keyButton({ a: 'cat', v: c.no, text: c.no, on: c.id === given, off: !canPlan })))}
      ${group('PILOT', html`${wide({ a: 'taxi', text: 'TAXI', tip: 'Tells the pilot to taxi to this catapult', on: Boolean(plan?.told), off: !canPlan || !isListed || plan.told || !given || jet.at === null })}${wide({ a: 'over', text: 'AGAIN', tip: 'The crew begins anew with this pilot, from where he stands', off: !isHere || !may('AGAIN').hat })}${wide({ a: 'remove', text: 'REMOVE', tip: 'The pilot is warned, and a minute later his aircraft is taken off the deck', on: isGoingAway, off: !(isGoingAway ? may('X REMOVE').hat : isHere && may('REMOVE').hat) })}`)}
      ${group('STATUS', html`${mark('SPARE', 'Ready for a pilot whose jet breaks')}${mark('DOWN', 'Broken')}`)}</div>
    <div class="line">${group('RESPOT', SETS.map(([v, tip]) => wide({ a: 'set', v, text: v, tip, on: isSetFor(look, v), off: !canWork })))}
      ${group('TURN', [[-15, '\u21ba', 'Left, 15 degrees'], [15, '\u21bb', 'Right, 15 degrees']].map(([v, text, tip]) => keyButton({ a: 'turn', v, text, tip, off: !canWork || !isStill || isGoing })))}
      ${group('TOW', keyButton({ a: 'stop', text: 'STOP', tip: 'It stands where it is', off: !canWork || !(isGoing || jet?.isBelow) }))}
      ${group('FIRST', keyButton({ a: 'first', text: 'FIRST', tip: 'Its tow, fuel and weapons before all other planned work', on: isFirst, off: !jet?.isCold || !(isFirst ? may('X FIRST').hat : may('FIRST').hat) }))}
      ${group('HANGAR', html`${keyButton({ a: 'lower', text: 'LOWER', off: !canWork || !isStill || jet.isBelow })}${keyButton({ a: 'raise', text: 'RAISE', off: !canWork || !isBelow })}`)}
      ${group('SPOT', keyButton({ a: 'away', text: 'OPEN', tip: 'Takes the jet off the deck at once: a player can appear here', off: !canWork || !isStill }))}
      ${group('DECK', [['AUTO', 'The system sets the deck and gives the catapults'], ['HAND', 'Only you do']].map(([v, tip]) => keyButton({ a: 'crew', v, text: v, tip, on: isWorked && (v === 'AUTO') === (crew === 'AUTO'), off: !canWork })))}
      ${group('FOD', wide({ a: 'walk', text: 'WALK', tip: 'Everybody walks the deck and looks for loose parts, once nothing launches or lands', on: walkAskedAt !== null, off: !(walkAskedAt === null ? may('FODWALK').hat : may('X FODWALK').hat) }))}</div>`;
}
