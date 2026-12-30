'use strict';

// The shape of each fact's field (docs/wip/DES-STATE-MODEL.md §5.7; STATE-MODEL-PLAN-S2 Task 6): how the generic client
// draws it, so the client holds no rule (H197).
//   text    the fact's tokens take free words, checked only on commit (DES §5.7): a route, a clearance, a taxi route,
//           a receiver and its options
//   range   a number: vertical in hundreds of feet [0, 600] (the brief), speed in knots [1, 999] (facts/speed.js isKt)
//   choice  the states a typed word reaches, in the fact's own state order
//   none    nothing can be typed: the fact has no grammar tokens (plan), or no controller kind (options.js
//           decides that one from the writers)
// The table names every registered fact; a fact without a row, a choice that is not one of the fact's states, or a
// shape other than `none` for a fact with no tokens stops the load (a programming error, as defineFact's checks).

const { FLIGHT_FACTS, PLACE_FACTS, SHIP_AIRCRAFT_FACTS } = require('./facts/index.js');
const { tokensFor } = require('./grammar/index.js');

const text = Object.freeze({ shape: 'text' });
const none = Object.freeze({ shape: 'none' });
const range = (lo, hi) => Object.freeze({ shape: 'range', range: Object.freeze([lo, hi]) });
const choice = (...choices) => Object.freeze({ shape: 'choice', choices: Object.freeze(choices) });

const SHAPES = Object.freeze({
  // flight facts (DES §5.2)
  rules: choice('VFR', 'SVFR', 'IFR'),                                          // X IFR/INIT/X SVFR, SVFR, IFR
  plan: none,                                                                   // no typed word: the world's and the SOT's
  vfrService: choice('NONE', 'FLIGHT_FOLLOWING'),                                // X FF, FF (TOWER is not typed)
  emergency: choice('NORMAL', 'MINIMUM_FUEL', 'URGENCY', 'DISTRESS'),            // X PAN, MINFUEL, PAN, MAYDAY
  clearance: text,
  radarId: choice('IDENTIFIED', 'TERMINATED'),                                  // RC, X RC
  frequency: text,                                                              // [FC]|MON <receiver> [options], CI
  control: text,                                                                // HO <receiver> [options], PU
  vertical: range(0, 600),
  speed: range(1, 999),
  lateral: text,
  surface: text,                                                                // T <route> <runway>…, runway words
  pattern: choice('IN_PATTERN', 'GO_AROUND', 'CLOSED_TRAFFIC'),                 // <leg>, GA, CL
  dueRegard: choice('WITH_ATC', 'DUE_REGARD'),                                  // X DUE, DUE
  // place facts (DES §5.10; questions.md Q9)
  runwayStatus: choice('OPEN', 'CLOSED', 'SUSPENDED_WORKS', 'SUSPENDED_INSPECTION'),
  releaseSwitch: choice('AUTO', 'REQUIRED'),
  runwayUse: text,                                                              // USE|ARR [approach], DEP, X USE
  atis: none,                                                                   // the world's (src/atis/loop.js)
  parApproach: text,                                                            // TDZE|TCH|DH|GPA <n>, X <word> (ADR 0190)
  // a ship's (carrier backend 1)
  airPlan: text,                                                                // WIN, CHG, CLOSE, X WIN
  landingArea: text,                                                            // PREP, RDY, FOUL <min>, MINWIND <kt>
  catapult: choice('SECURED', 'LAUNCHING'),                                     // SEC, LCH
  flyingCase: text,                                                             // CASE <n>, LCASE <n>
  delta: text,                                                                  // DELTA <min>
  shipNumbers: text,                                                            // MRAD, DRAD <deg>, DIV <field>, X …
  shipOrder: text,                                                              // HELM <course>/<kt>, FORM, STN, GUARD, X …
  ownFormations: text,                                                          // SAVE <name>, X SAVE <name>
  deckJets: text,                                                               // TOW, LOWER, RESPOT, … <side>
  deckCrew: text,                                                               // DECK AUTO|HAND
  deckTeams: none,                                                              // the world's (ship/deck/crew/drive.js)
  deckFirst: text,                                                              // FIRST <side>, FODWALK, REMOVE <side>, AGAIN <side>, X …
  deckLights: text,                                                             // LIGHTS AUTO|OFF|NAV|LAUNCH|RECOVERY
  // a ship aircraft's (ADR 0220)
  launch: text,                                                                 // LIST, EVT, ORD, CAT, HOLD, UP, DOWN, TAXI, …
  recovery: text,                                                               // CKIN, EAT, ESTB, COMM, WO, …
  tanker: choice('SOUR'),                                                       // SOUR
});

/** The load-time check (see the head of this file). */
function checkShapes() {
  for (const [name, mod] of [...Object.entries(FLIGHT_FACTS), ...Object.entries(PLACE_FACTS), ...Object.entries(SHIP_AIRCRAFT_FACTS)]) {
    if (!Object.hasOwn(SHAPES, name)) throw new Error(`options-shape: fact ${name} has no shape`);
    const s = SHAPES[name];
    if (s.shape === 'choice') {
      const odd = s.choices.find(c => !mod.states.includes(c));
      if (odd !== undefined) throw new Error(`options-shape: ${name} choice ${odd} is not one of its states`);
    }
    if (s.shape !== 'none' && tokensFor(name).length === 0) throw new Error(`options-shape: ${name} has no tokens: its shape is none`);
  }
  if (Object.hasOwn(FLIGHT_FACTS, 'requests') || Object.hasOwn(PLACE_FACTS, 'requests') || Object.hasOwn(SHIP_AIRCRAFT_FACTS, 'requests')) {
    throw new Error('options-shape: a fact named requests would collide with the Options requests key');
  }
}
checkShapes();

/** The shape part of a Description: `{ shape, range? , choices? }`, fresh arrays. */
function shapeOf(fact) {
  const s = SHAPES[fact];
  if (s.shape === 'range') return { shape: 'range', range: [...s.range] };
  if (s.shape === 'choice') return { shape: 'choice', choices: [...s.choices] };
  return { shape: s.shape };
}

module.exports = { SHAPES, shapeOf };
