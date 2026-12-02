'use strict';

// The carrier's launch strip type (docs/adr/0156): PriFly creates it on deck; in Case II and III departure control
// (CV_DEP) works it airborne to KILO. Whoever holds it last drops it or hands it to the Marshal, where it becomes the
// flight's CV_RECOVERY in place (carrier/handoffs.js). A recovery that traps becomes one again, ON_DECK (docs/adr/0157). State names collide with no other strip type's but DROPPED
// (ADR 0074's rule): MISSION has AIRBORNE, so this one is CV_AIRBORNE.
// The state-owner table is keyed by state and names roles (docs/wip/DES-ROLES.md §4.2).
const { ROLES } = require('../roles');
const { _handTo, _receiverPresent, NO_RECEIVER } = require('./nla-common');

const LAUNCH_STATES = ['ON_DECK', 'CV_AIRBORNE', 'KILO', 'DROPPED'];

const LAUNCH_STATE_OWNERS = {
  ON_DECK:     [ROLES.CV_PRIFLY],
  CV_AIRBORNE: [ROLES.CV_DEP],
  KILO:        [ROLES.CV_DEP],
};

/** A handoff to the Marshal beside the NLA, inhibited while no Marshal is present (staffed or consolidated). */
function _toMarshal(kind, ctx) {
  const item = { carrierHandoff: kind, toState: 'STACK' };
  if (!_receiverPresent(ctx, ROLES.CV_MARSHAL)) item.inhibited = NO_RECEIVER;
  return item;
}

/**
 * The launch NLA, with the buttons beside it (`also`, docs/adr/0157). A launch takes the ship's Case at the moment PriFly
 * launches it (ADR 0156 §2): Case I has no departure control, so PriFly's button is DROP, with TO MARSHAL beside it; in II
 * and III it is LAUNCHED, to departure control, with DROP beside it (a trapped jet that stays on deck, ADR 0157), which stays
 * when LAUNCHED is inhibited. At KILO departure control has DROP and TO MARSHAL.
 */
function computeLaunchNla(strip, flightData, now, ctx) {
  switch (strip.state) {
    case 'ON_DECK': {
      if (ctx.carrierCase() === 'I') return { toState: 'DROPPED', also: [_toMarshal('LAUNCH_TO_MARSHAL', ctx)] };
      const also = [{ toState: 'DROPPED' }];
      return _handTo(ctx, ROLES.CV_DEP, { toState: 'CV_AIRBORNE', carrierHandoff: 'LAUNCH_TO_DEPARTURE', also }, { inhibitExtra: { also } });
    }
    case 'CV_AIRBORNE': return { toState: 'KILO' };
    case 'KILO':        return { toState: 'DROPPED', also: [_toMarshal('DEPARTURE_TO_MARSHAL', ctx)] };
    default:            return null;
  }
}

const family = {
  stripType: 'CV_LAUNCH',
  states: LAUNCH_STATES,
  initialState: 'ON_DECK',
  stateOwners: LAUNCH_STATE_OWNERS,
  creatorOwnsInitialState: true,
  computeNla: computeLaunchNla,
  // The receiving role of each state's NLA transfer (authority/transfers.js); the Case I TO MARSHAL and KILO's are carrier
  // handoffs beside the NLA (`also`), listed from carrier/handoffs.js
  transfersTo: { ON_DECK: ROLES.CV_DEP },
  // A launch is a movement whichever state it is dropped from: a Case I launch has no airborne state (ADR 0156).
  countablePreDropStates: ['ON_DECK', 'CV_AIRBORNE', 'KILO'],
  excludedWhenNotCountable: 'NEVER_DEPARTED',
  replicaStateOnReceipt: null,
  senderStateOnAccept: null,
  coordinationEligibleState: undefined,
  tofiEligibleState: undefined,
  // DES-ROLES §4.2a: which topology keys a HANDOFF of this strip type follows (topology.js); null = not coordinated
  handoffDirection: null,
  // docs/adr/0099 §4: never split or joined (carrier control is its own regime)
  splitEligibleStates: [],
  joinEligibleStates: [],
  groundStates: [],
};

module.exports = { family, LAUNCH_STATES, LAUNCH_STATE_OWNERS, computeLaunchNla };
