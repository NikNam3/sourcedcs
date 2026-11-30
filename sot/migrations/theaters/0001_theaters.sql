-- The theaters domain's table (DES-SSOT-P05 §5.1): one row per DCS theater, keyed by the name GetTheatre returns.
-- The record is the theater's fields (domains/theaters/validate.ts).

create schema sot_theaters;

create table sot_theaters.theaters (
  key text primary key,
  record jsonb not null
);
