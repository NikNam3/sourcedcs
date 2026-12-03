'use strict';
import { ROLES } from '../roles.js';
import { roleOf } from '../facility-topology.js';
import { getEfspBays } from '../efsp-state.js';
import { pickRack } from '../rack-pick.js';

// Who may originate which Strip, and in which of their own Bays (the + New Strip bar, the dot-commands, the carrier
// check-in and the VFR menu read it). Split out of create-strip.js: the table and its readers, no DOM.

// WP4A (docs/adr/0014) started this as CTR self-originating ARRIVAL Strips
// — the same "no Facility further upstream is built yet" terminus stub
// OPS/DEPARTURE always had. docs/adr/0023 opens the same right to AP (for
// ARRIVAL, matching guide §4.1's "all" strip types for AP) and adds
// OVERFLIGHT for both — real pop-up ATC scenarios (a VFR aircraft picking
// up an IFR clearance airborne, an aircraft transiting Center's airspace
// without landing at Incirlik) have no sending Facility to HANDOFF from,
// so whichever Position takes the call originates the Strip directly.
//
// Every (Position, strip type) origin this app can ever originate a Strip from —
// a flat, exhaustive list rather than a priority order. An earlier version
// of this picked OPS unconditionally whenever it was held, silently
// ignoring AP/CTR even if ALSO held — wrong per guide §4.8.1's own
// framing: "under low manning the combined case is the NORMAL case," not
// an edge case to deprioritize. A controller holding OPS+AP+CTR at once
// (entirely plausible under low manning) must be able to originate any of
// the three, not just whichever this list happened to check first.
//
// Keyed by role (DES-ROLES §4.2): a held Position originates what its role does (createStripOriginsFor). A row names
// which of the acting Position's own Bays the Strip is created in, never a Bay id: the Bay that holds the strip type
// (`holdsStripType`, docs/adr/0087), or the ordinary Bay that implies the Strip's start state (`impliesState`), as the
// server's CreateStrip reads the Bay (board/ops/create-strip.js). The snapshot's Bay descriptors carry both.
const CREATE_STRIP_ORIGINS = [
  { role: ROLES.OPS, bay: { impliesState: 'PROPOSED' }, stripType: undefined,     label: 'OPS · Departure' },
  // H164 FT-Q2 a: Clearance Delivery originates a departure for a pilot who calls with nothing filed at OPS. It starts
  // in PENDING_CLEARANCE in CD's own Bay: PROPOSED is OPS's state, and a CD Strip there could never move.
  { role: ROLES.CD, bay: { impliesState: 'PENDING_CLEARANCE' }, stripType: undefined, label: 'CD · Departure', initialState: 'PENDING_CLEARANCE' },
  { role: ROLES.AP, bay: { impliesState: 'INBOUND' }, stripType: 'ARRIVAL',     label: 'AP · Arrival' },
  { role: ROLES.AP, bay: { holdsStripType: 'OVERFLIGHT' }, stripType: 'OVERFLIGHT',  label: 'AP · Overflight' },
  { role: ROLES.CTR, bay: { impliesState: 'INBOUND' }, stripType: 'ARRIVAL',     label: 'CTR · Arrival' },
  { role: ROLES.CTR, bay: { holdsStripType: 'OVERFLIGHT' }, stripType: 'OVERFLIGHT',  label: 'CTR · Overflight' },
  // WP4A second slice — TAC_C2/GCI self-originate a standalone MISSION
  // Strip (guide §9.8), for a mission that never needs to touch ATC-
  // controlled airspace at all. Distinct from a MISSION Strip minted as a
  // TOFI ENTRY exchange's byproduct (crc-sync's board/tofi.js
  // `receiveTofiProposal`), which shares its flight data with the ATC-side Strip
  // instead — both paths coexist, same "origin OR replica" duality
  // DEPARTURE/ARRIVAL Strips already have. GCI has no Tasked/Airborne Bay
  // of its own (guide §4.2 only gives those to TAC_C2 — AIC/GCI get the
  // narrower On Station/Committed/Coordination set), so its origin starts
  // already ON_STATION rather than at MISSION's default TASKED, matching
  // the one Bay it actually has to land in.
  { role: ROLES.TAC_C2, bay: { impliesState: 'TASKED' }, stripType: 'MISSION', label: 'TAC_C2 · Mission' },
  { role: ROLES.GCI, bay: { impliesState: 'ON_STATION' }, stripType: 'MISSION', label: 'GCI · Mission', initialState: 'ON_STATION' },
  // The carrier (crc-sync docs/adr/0156): the Marshal originates the recovery, which joins the stack, and PriFly the launch,
  // on deck, each by its side number. Departure and the lanes receive their Strips by a carrier handoff and create none.
  { role: ROLES.CV_MARSHAL, bay: { impliesState: 'STACK' }, stripType: 'CV_RECOVERY', label: 'Marshal · Recovery' },
  { role: ROLES.CV_PRIFLY, bay: { impliesState: 'ON_DECK' }, stripType: 'CV_LAUNCH', label: 'PriFly · Launch' },
];

/**
 * crc-sync docs/adr/0146: the IFR strip types a VFR strip held at `positionId` can become (ChangeFlightRules to IFR): the
 * ones that Position originates (this table, the server's canCreateStripType), DEPARTURE/ARRIVAL/OVERFLIGHT only.
 * @returns {{stripType:string, label:string}[]}
 */
export function ifrStripTypesAt(positionId) {
  return createStripOriginsFor(positionId)
    .filter(o => ['DEPARTURE', 'ARRIVAL', 'OVERFLIGHT'].includes(o.stripType || 'DEPARTURE'))
    .map(o => ({ stripType: o.stripType || 'DEPARTURE', label: o.label.split(' · ')[1] || o.stripType }))
    .filter((o, i, all) => all.findIndex(x => x.stripType === o.stripType) === i);
}

/**
 * The one Bay of `positionId` a row names (see CREATE_STRIP_ORIGINS), or null: none, or several (no silent pick). A Bay
 * with a `view` is a special board (the SFA frequencies, the final), reached by a transfer, never a create target: it is
 * no candidate (AP's `ap-sfa` implies INBOUND as `ap-inbound` does).
 */
function _originBay(positionId, want, bays) {
  const mine = (bays || []).filter(b => b && b.positionId === positionId && !b.view);
  const match = want.holdsStripType
    ? mine.filter(b => b.holdsStripType === want.holdsStripType)
    : mine.filter(b => !b.holdsStripType && b.impliesState === want.impliesState);
  return match.length === 1 ? match[0] : null;
}

/**
 * The origins of one Position, by its role: each table row of the role whose Bay the Position has, with `actingPositionId`,
 * `bayId` and `rackId` set to the Position's own. The label names the Position when its id is not the role's name (two AP
 * Positions read apart). [] for an unknown Position; a row whose Bay the Position lacks is not offered, nor one whose
 * Bay has several Racks: a create has no Rack to drop on, and the first of several is never picked (rack-pick.js).
 * @param {object[]} [bays] the snapshot's Bay descriptors (default: the Board's)
 */
export function createStripOriginsFor(positionId, bays = getEfspBays()) {
  const role = roleOf(positionId);
  if (!role) return [];
  const out = [];
  for (const { bay: want, ...o } of CREATE_STRIP_ORIGINS.filter(r => r.role === role)) {
    const bay = _originBay(positionId, want, bays);
    const rack = bay ? pickRack(bay) : null;
    if (!rack || !rack.rackId) continue;
    out.push({ ...o, actingPositionId: positionId, bayId: bay.bayId, rackId: rack.rackId,
      label: positionId === role ? o.label : `${positionId} · ${o.label.split(' · ')[1] || o.label}` });
  }
  return out;
}
