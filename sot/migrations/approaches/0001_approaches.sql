-- The approaches domain (docs/adr/0216): one row per published approach chart, keyed <ICAO>/<runway>/<type>. The record is
-- what an aircraft flies: the starts, the final course, the missed approach (domains/approaches/validate.ts).

create schema sot_approaches;

create table sot_approaches.published (
  key text primary key,
  record jsonb not null
);
