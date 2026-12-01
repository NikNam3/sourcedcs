-- The frequencies domain's table (DES-SSOT-P05-FREQ §4): one row per station frequency, keyed <owner>/<service>.
-- The record is { mhz, setAt, setBy, setAtClock? } (domains/frequencies/).

create schema sot_frequencies;

create table sot_frequencies.frequencies (
  key text primary key,
  record jsonb not null
);
