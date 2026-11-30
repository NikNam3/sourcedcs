// The domains the running SOT serves, in this order: the sim (built with its clock and tracker, wire-sim.ts), then
// flight-plans and bookings, then the reference domains theaters, airfields, weapons and units. start.ts registers
// exactly this list.

import { createAirfieldsDomain } from './airfields/domain.ts';
import { createBookingsDomain } from './bookings/domain.ts';
import { createFlightPlansDomain } from './flight-plans/domain.ts';
import type { Domain, DomainRegistry } from './registry.ts';
import { createTheatersDomain } from './theaters/domain.ts';
import { createUnitsDomain } from './units/domain.ts';
import { createWeaponsDomain } from './weapons/domain.ts';

export function servedRegistry(sim: Domain, now: () => Date): DomainRegistry {
  return {
    domains: [
      sim,
      createFlightPlansDomain({ now }),
      createBookingsDomain({ now }),
      createTheatersDomain(),
      createAirfieldsDomain(),
      createWeaponsDomain(),
      createUnitsDomain(),
    ],
  };
}
