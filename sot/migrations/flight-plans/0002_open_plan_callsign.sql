-- A callsign is held only by an open plan (state-model stage 2, DES-STATE-MODEL §5.2 plan): one whose status is
-- submitted or active. A closed, cancelled or purged plan stays readable and frees its callsign for the next filing.
-- store.ts names the same predicate in its ON CONFLICT and its lookups.

alter table sot_flight_plans.plans drop constraint plans_aircraft_id_key;

create unique index plans_open_callsign on sot_flight_plans.plans (aircraft_id)
  where record->>'status' in ('submitted', 'active');
