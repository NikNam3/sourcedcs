-- The routes domain's stereo table (docs/wip/DES-STEREO.md §4): one row per stereo route, keyed by its name (KEMER1).
-- The record is the route's fields (domains/routes/validate.ts).

create schema sot_routes;

create table sot_routes.stereo (
  key text primary key,
  record jsonb not null
);
