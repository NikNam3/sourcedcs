-- The airfields domain's table (DES-SSOT-P05 §5.1): one row per DCS airfield, keyed by <theater>/<dcsId>. The
-- record is the airfield's fields (domains/airfields/validate.ts). The index serves the per-theater rules.

create schema sot_airfields;

create table sot_airfields.airfields (
  key text primary key,
  record jsonb not null
);

create index airfields_theater on sot_airfields.airfields ((record->>'theater'));
