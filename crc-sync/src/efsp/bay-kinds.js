'use strict';

// What a Bay is for, read off its `view` (DES-ROLES §4.3: a Bay's job is its view, never its id). Pure, no config.
//   coordination    the Bay a cross-Facility coordination replica lands in at a Position (docs/adr/0015; facility-bays.js
//                   coordinationBayFor): at most one per Position. Its id's `-coordination` suffix is a convention only.
//   final, sfa-freqs  a Bay whose component replaces the Strips (a PAR final, the SFA frequency board): a VFR strip does
//                   not go there, and ChangeFlightRules moves a Strip out of one.
// The OPS filed-plan queue (`filed-plans`) is gone: filed plans post themselves as Strips (DES-V26 §3,
// facility-schema-bays.js REMOVED_VIEWS).

const COORDINATION_VIEW = 'coordination';
const COMPONENT_VIEWS = Object.freeze(['final', 'sfa-freqs']);

/** Is this Bay a Position's Coordination Bay? */
function isCoordination(bay) { return !!bay && bay.view === COORDINATION_VIEW; }

/** Does this Bay show a component in place of its Strips? */
function isComponentView(bay) { return !!bay && COMPONENT_VIEWS.includes(bay.view); }

module.exports = { COORDINATION_VIEW, COMPONENT_VIEWS, isCoordination, isComponentView };
