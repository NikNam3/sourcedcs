// The domains the running SOT serves, in this order: the sim (built with its clock and tracker, wire-sim.ts), then
// flight-plans, airspaces and bookings, then the reference domains theaters, airfields, weapons, units and weather, then
// frequencies (stamped with the wall clock, DES-SSOT-P05-FREQ §4), then routes (DES-STEREO), then points
// (docs/adr/0193), then charts (docs/adr/0202), then approaches
// (docs/adr/0215). start.ts registers exactly this list. An item whose ops and per-operation senders disagree stops
// start-up here (op-senders.ts).

import { createAirfieldsDomain } from './airfields/domain.ts';
import { createAirspacesDomain } from './airspaces/domain.ts';
import { createApproachesDomain } from './approaches/domain.ts';
import { createBookingsDomain } from './bookings/domain.ts';
import { createChartsDomain } from './charts/domain.ts';
import { createFlightPlansDomain } from './flight-plans/domain.ts';
import { createFrequenciesDomain } from './frequencies/domain.ts';
import { checkOpSenders } from './op-senders.ts';
import type { Domain, DomainRegistry } from './registry.ts';
import { createPointsDomain } from './points/domain.ts';
import { createRoutesDomain } from './routes/domain.ts';
import { createTheatersDomain } from './theaters/domain.ts';
import { createUnitsDomain } from './units/domain.ts';
import { createWeatherDomain } from './weather/domain.ts';
import { createWeaponsDomain } from './weapons/domain.ts';

export function servedRegistry(sim: Domain, now: () => Date): DomainRegistry {
  const registry: DomainRegistry = {
    domains: [
      sim,
      createFlightPlansDomain({ now }),
      createAirspacesDomain({ now }),
      createBookingsDomain({ now }),
      createTheatersDomain(),
      createAirfieldsDomain(),
      createWeaponsDomain(),
      createUnitsDomain(),
      createWeatherDomain({ now }),
      createFrequenciesDomain({ now }),
      createRoutesDomain(),
      createPointsDomain(),
      createChartsDomain(),
      createApproachesDomain(),
    ],
  };
  checkOpSenders(registry);
  return registry;
}
