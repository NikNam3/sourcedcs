-- The points domain's published table (docs/adr/0192): one row per published waypoint, keyed by its name. The record is
-- the point's fields (domains/points/validate.ts).

create schema sot_points;

create table sot_points.published (
  key text primary key,
  record jsonb not null
);
