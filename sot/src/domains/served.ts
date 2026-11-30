// The domains the running SOT serves, in this order: the sim (built with its clock and tracker, wire-sim.ts), then
// flight-plans, bookings and theaters. start.ts registers exactly this list.

import { createBookingsDomain } from './bookings/domain.ts';
import { createFlightPlansDomain } from './flight-plans/domain.ts';
import type { Domain, DomainRegistry } from './registry.ts';
import { createTheatersDomain } from './theaters/domain.ts';

export function servedRegistry(sim: Domain, now: () => Date): DomainRegistry {
  return {
    domains: [sim, createFlightPlansDomain({ now }), createBookingsDomain({ now }), createTheatersDomain()],
  };
}
