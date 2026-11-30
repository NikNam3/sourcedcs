-- The flight-plans domain's table (DES-SSOT-P04 §5.1): every active DD1801 plan, one per callsign. The record is
-- the plan without its id, which is the row's. Deleting a row frees its callsign.

create schema sot_flight_plans;

create table sot_flight_plans.plans (
  id bigint generated always as identity primary key,
  aircraft_id text not null unique,
  record jsonb not null
);
