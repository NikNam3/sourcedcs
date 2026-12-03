'use strict';

// Which held Position a controller acts as when nothing names one for certain (DES-ROLES §8b, ROLES-PLAN-S6 C4a): a dot
// command on a Strip, a frequency edit. `held` is the candidates (the Positions held at the Facility in question):
//   1. `prefer` when it is one of them (the Strip's owner, the panel's own "as" pick);
//   2. else the Position tab the controller clicked (panel/state.js; the panel's auto-selected first tab is not a click),
//      when it is one of them;
//   3. else the only one;
//   4. else a refusal naming the choice. Never "the first held". A leaf module: it imports nothing.

/**
 * @param {{held?: string[], prefer?: string|null, clicked?: string|null}} a
 * @returns {{positionId: string}|{refused: string, choices: string[]}}
 */
export function pickActing({ held = [], prefer = null, clicked = null } = {}) {
  const choices = Array.isArray(held) ? held.filter(p => typeof p === 'string') : [];
  if (prefer && choices.includes(prefer)) return { positionId: prefer };
  if (clicked && choices.includes(clicked)) return { positionId: clicked };
  if (choices.length === 1) return { positionId: choices[0] };
  if (!choices.length) return { refused: 'no Position held for this', choices };
  return { refused: `you hold ${choices.join(' and ')}: click the Position tab to act as`, choices };
}
