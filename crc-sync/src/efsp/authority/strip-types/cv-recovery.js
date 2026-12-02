'use strict';

// The carrier's recovery strip type (docs/adr/0156). The Marshal creates it (or receives a launch, converted in place);
// the flight's own Case, held on its Marshal-stack entry (`ctx.carrierCaseOf`), picks the chain (docs/adr/0157):
//   Case I:      STACK (Marshal) -SGNL C-> SIGNAL_CHARLIE (PriFly) -TRAPPED-> CV_LAUNCH ON_DECK (PriFly)
//                                                     BOLTER: stays SIGNAL_CHARLIE
//   Case II/III: STACK -> COMMENCED (Marshal) -> FINAL_APPROACH -> DIRTY -> BULLSEYE (lane) -TRAPPED-> CV_LAUNCH ON_DECK (PriFly)
//                                                     BOLTER: CV_PATTERN (lane), which offers TRAPPED / BOLTER again
// There is no pattern in Case I (the human, 2026-11-10): SIGNAL_CHARLIE is "cleared to land", PriFly's alone. The trap is
// the landing; the drop of the launch it became ends the Strip.
// The state-owner table is keyed by state and names roles (docs/wip/DES-ROLES.md §4.2).

const { ROLES } = require('../roles');
const { _handTo, NO_RECEIVER } = require('./nla-common');

// The approach lanes: one role, held by every lane Position of the carrier Facility (the carrier file's `receivers` alternate list, in feed order).
const CV_LANES = [ROLES.CV_APP];

const RECOVERY_STATES = ['STACK', 'COMMENCED', 'FINAL_APPROACH', 'DIRTY', 'BULLSEYE', 'CV_PATTERN', 'SIGNAL_CHARLIE', 'DROPPED'];

const RECOVERY_STATE_OWNERS = {
  STACK:          [ROLES.CV_MARSHAL],
  COMMENCED:      [ROLES.CV_MARSHAL],
  FINAL_APPROACH: CV_LANES,
  DIRTY:          CV_LANES,
  BULLSEYE:       CV_LANES,
  CV_PATTERN:     CV_LANES,
  SIGNAL_CHARLIE: [ROLES.CV_PRIFLY],
};

/**
 * The end of an approach (ADR 0157): TRAPPED is the NLA, BOLTER the other button beside it (`also`). In Case II/III the
 * trap hands the jet to PriFly, so it is inhibited while PriFly is not present (staffed or consolidated); the bolter never is.
 */
function _trapOrBolter(sequenced, ctx) {
  if (!sequenced) {
    return { toState: 'ON_DECK', carrierHandoff: 'CASE_I_TRAPPED', also: [{ carrierHandoff: 'CASE_I_BOLTER', toState: 'SIGNAL_CHARLIE' }] };
  }
  const also = [{ carrierHandoff: 'BOLTER', toState: 'CV_PATTERN' }];
  return _handTo(ctx, ROLES.CV_PRIFLY, { toState: 'ON_DECK', carrierHandoff: 'TRAPPED', also }, { inhibitExtra: { also } });
}

/** The recovery NLA (ADR 0156 §4, §5; ADR 0157), with its `also` buttons. Every trigger is a controller gesture. */
function computeRecoveryNla(strip, flightData, now, ctx) {
  const caseValue = ctx.carrierCaseOf(strip) || ctx.carrierCase();
  switch (strip.state) {
    case 'STACK':
      if (!ctx.carrierInStack(strip)) return { inhibited: 'not in the Marshal stack — give it a stack position first' };
      if (caseValue === 'I') {
        return _handTo(ctx, ROLES.CV_PRIFLY, { toState: 'SIGNAL_CHARLIE', carrierHandoff: 'CASE_I_TO_PRIFLY' });
      }
      return { toState: 'COMMENCED', carrierHandoff: 'COMMENCE' };
    case 'COMMENCED': {
      const lane = ctx.carrierLaneFor(strip);
      if (!lane) return { inhibited: NO_RECEIVER };
      return { toState: 'FINAL_APPROACH', transferTo: lane, carrierHandoff: 'TO_APPROACH' };
    }
    case 'FINAL_APPROACH': return { toState: 'DIRTY' };
    case 'DIRTY':          return { toState: 'BULLSEYE' };
    case 'BULLSEYE':
    case 'CV_PATTERN':     return _trapOrBolter(true, ctx);
    case 'SIGNAL_CHARLIE': return _trapOrBolter(false, ctx);
    default:               return null;
  }
}

const family = {
  stripType: 'CV_RECOVERY',
  states: RECOVERY_STATES,
  initialState: 'STACK',
  stateOwners: RECOVERY_STATE_OWNERS,
  creatorOwnsInitialState: true,
  computeNla: computeRecoveryNla,
  // The receiving role of each state's NLA transfer (authority/transfers.js): STACK's in Case I, the trap's from the lanes.
  // COMMENCED's lane is not here: it is the TO_APPROACH carrier handoff's, fed in push order (ctx.carrierLaneFor)
  transfersTo: { STACK: ROLES.CV_PRIFLY, BULLSEYE: ROLES.CV_PRIFLY, CV_PATTERN: ROLES.CV_PRIFLY },
  // The trap is the landing, and a trapped recovery is a launch from then on (ADR 0157): its drop is counted as CV_LAUNCH's.
  // A recovery that is dropped (a divert, an error) never landed here.
  countablePreDropStates: [],
  excludedWhenNotCountable: 'NEVER_LANDED',
  replicaStateOnReceipt: null,
  senderStateOnAccept: null,
  coordinationEligibleState: undefined,
  tofiEligibleState: undefined,
  // DES-ROLES §4.2a: which topology keys a HANDOFF of this strip type follows (topology.js); null = not coordinated
  handoffDirection: null,
  splitEligibleStates: [],
  joinEligibleStates: [],
  groundStates: [],
};

module.exports = { family, CV_LANES, RECOVERY_STATES, RECOVERY_STATE_OWNERS, computeRecoveryNla };
