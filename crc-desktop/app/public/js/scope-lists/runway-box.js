'use strict';

// The tower's runway safety box (STATE-MODEL-PLAN-S4-ALERTS Task 13; ASDE-X's alert window): one row per RUNWAY alert,
// runway, callsigns and the condition, a new one flashing until the silence key (ACK) acknowledges it. ARR OFF turns this
// tower's arrival alerts off for crc-sync's arrivalsOffSec (ARR ON brings them back). Only at a tower: crc-sync names
// this controller's tower Positions (towerPositions); elsewhere the box does not exist.

import { alertsOfKind, arrivalAlertsOffAt, towerPositions } from '../panels/efsp/alerts-state.js';
import { getActingPositions, sendAlertInhibit } from '../panels/efsp/efsp-ws.js';
import { takesRunwayBox } from '../maps/approach-look.js';
import { mountListFrame } from './list-frame.js';

const acked = new Set();

/** @returns {{ id:string, text:string }[]} */
export function runwayBoxRows(alerts) {
  return alerts.filter(a => a.kind === 'RUNWAY').map(a => ({ id: a.id, text: [a.runway, ...(a.callsigns || []), a.text].join(' ') }));
}

/** The tower Position this controller acts at, or null. */
const towerActing = () => towerPositions().find(p => getActingPositions().includes(p)) ?? null;

export function mountRunwayBox(view) {
  return mountListFrame(view, {
    key: 'runway', fallback: { x: 8, y: 240 },
    keepsEmpty: () => arrivalAlertsOffAt().length > 0, // its ARR ON key
    shown: () => view.show.runway ?? takesRunwayBox(view), // a Center map has it for an Approach map alone
    present: () => towerPositions().length > 0,
    title: () => (arrivalAlertsOffAt().length ? 'RWY  ARR OFF' : 'RWY'),
    rows: () => runwayBoxRows(alertsOfKind('RUNWAY')).map(r => ({ ...r, cls: acked.has(r.id) ? '' : 'scope-list-row-new' })),
    buttons: () => {
      const at = towerActing();
      const off = arrivalAlertsOffAt().length > 0;
      return [
        { label: 'ACK', title: 'Silence', onClick: () => { for (const a of alertsOfKind('RUNWAY')) acked.add(a.id); } },
        ...(at ? [{ label: off ? 'ARR ON' : 'ARR OFF', title: off ? 'Arrival alerts back on' : 'Arrival alerts off for a while', onClick: () => sendAlertInhibit(at, 'ARRIVALS', !off) }] : []),
      ];
    },
  });
}
