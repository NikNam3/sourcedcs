'use strict';

// What a Bay is for, read off its `view` (DES-ROLES §4.3: a Bay's job is its view, never its id). Pure, no config.
//   filed-plans     OPS's filed-plan queue: a Bay that shows cards, so no fallback and no receipt files a Strip into
//                   it; a controller may still create a Strip there or move one in, as any ordinary Bay.
//   coordination    the Bay a cross-Facility coordination replica lands in at a Position (docs/adr/0015; facility-bays.js
//                   coordinationBayFor): at most one per Position. Its id's `-coordination` suffix is a convention only.
//   final, sfa-freqs  a Bay whose component replaces the Strips (a PAR final, the SFA frequency board): a VFR strip does
//                   not go there, and ChangeFlightRules moves a Strip out of one.

const FILED_PLANS_VIEW = 'filed-plans';
const COORDINATION_VIEW = 'coordination';
const COMPONENT_VIEWS = Object.freeze(['final', 'sfa-freqs']);

/** Is this Bay the filed-plan queue? */
function isFiledPlans(bay) { return !!bay && bay.view === FILED_PLANS_VIEW; }

/** Is this Bay a Position's Coordination Bay? */
function isCoordination(bay) { return !!bay && bay.view === COORDINATION_VIEW; }

/** Does this Bay show a component in place of its Strips? */
function isComponentView(bay) { return !!bay && COMPONENT_VIEWS.includes(bay.view); }

module.exports = { FILED_PLANS_VIEW, COORDINATION_VIEW, COMPONENT_VIEWS, isFiledPlans, isCoordination, isComponentView };
