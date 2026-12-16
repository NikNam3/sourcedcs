-- The airspaces domain's table (DES-SSOT-P05-AIRSPACE §5.1): one row per airspace definition, keyed by
-- <theater>/<airspaceId>. The record is domains/airspaces/validate.ts's StoredAirspace; the version counts its changes.
-- The index serves the per-theater rules.

create schema sot_airspaces;

create table sot_airspaces.airspaces (
  key text primary key,
  record jsonb not null,
  version int not null default 1
);

create index airspaces_theater on sot_airspaces.airspaces ((record->>'theater'));
