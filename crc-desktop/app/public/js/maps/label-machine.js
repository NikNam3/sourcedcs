'use strict';

// What the pointer is doing with a label of one map, as a state machine (docs/adr/0203). A state is `{ at, id, field, dragged }`:
//   IDLE     on no label
//   HOVER    on contact `id`, and on the value `field` of it, if a click there would do something: its label is open
//   PRESSED  the button is down on it: a click or a drag, not known yet
//   MOVING   the label follows the pointer
//   TURNING  a heading is being drawn from the contact
//   MENU     the popup of `field` is open: the label stays open under it, wherever the pointer goes
// An event that a state does not name changes nothing. Pure, and a leaf; map-interactions.js feeds it and does what follows.

/** How far a press travels before it is a drag. MapLibre's clickTolerance is the same, so every press is one or the other. */
export const DRAG_PX = 8;
/** The value whose drag draws a new heading instead of moving the label. */
const TURNS = 'heading';

export const IDLE = Object.freeze({ at: 'IDLE', id: null, field: null, dragged: false });

const idle = () => IDLE;
const hover = (state, { id = null, field = null }) => (id === null ? IDLE : { at: 'HOVER', id, field, dragged: false });
const press = (state, { id, field = null }) => ({ at: 'PRESSED', id, field, dragged: false });
const travel = (state, { px }) => (px < DRAG_PX ? state : { ...state, at: state.field === TURNS ? 'TURNING' : 'MOVING', dragged: true });
const release = (state) => ({ ...state, at: 'HOVER' });

const MACHINE = {
  IDLE: { point: hover, press },
  HOVER: { point: hover, press, gone: idle, open: (state, { field }) => ({ ...state, at: 'MENU', field }) },
  PRESSED: { travel, release, gone: idle },
  MOVING: { release, gone: idle },
  TURNING: { release, cancel: idle, gone: idle },
  MENU: { close: idle, gone: idle },
};
export const LABEL_STATES = Object.keys(MACHINE);

/**
 * @param {object} state @param {string} type `point` ({ id, field }: the pointer is on it, or on nothing), `press` ({ id, field }),
 *   `travel` ({ px } from where it was pressed), `release`, `cancel` (Esc), `open` ({ field }: its popup), `close`, `gone` (the contact)
 * @returns {object} the next state, the same object when nothing changed
 */
export function step(state, type, detail = {}) {
  const next = MACHINE[state.at][type]?.(state, detail) ?? state;
  return next.at === state.at && next.id === state.id && next.field === state.field && next.dragged === state.dragged ? state : next;
}

/** The value drawn lit: the one a click or the open popup is about. */
export const litField = ({ at, field }) => (at === 'MOVING' ? null : field);
