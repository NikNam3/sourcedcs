'use strict';
import { facilityOfPosition } from '../panels/efsp/facility-topology.js';

/** The radars an Approach map keeps to: its Facility's approach radars, else what else that Facility looks through (a tower has no approach
 * radar), whatever a Center or another approach control held beside it sees. A map that names no Facility goes by the kind alone. */
export function approachRadars(radars, facility) {
  const its = facility ? radars.filter(r => (r.grantedBy ?? []).some(p => facilityOfPosition(p) === facility)) : radars;
  const approach = its.filter(r => r.type === 'approach' || r.carrierRadar === 'approach');
  return approach.length ? approach : its;
}
