-- The sim domain's tables. sot_sim.mission is the one current mission (ADR 0086, 0108): a single row, replaced on
-- every roll. last_at_zulu_ms is the session's highest sim-clock reading, saved apart from the row's changes.

create schema sot_sim;

create table sot_sim.mission (
  one_row boolean primary key default true check (one_row),
  id text not null,
  seq integer not null check (seq >= 1),
  reason text not null check (reason in ('FIRST', 'MISSION_START', 'MISSION_CHANGED', 'CLOCK_STEP_BACK')),
  theater text not null,
  fingerprint text,
  started_zulu_ms double precision,
  reset text not null check (reset in ('YES', 'NO', 'PENDING')),
  last_at_zulu_ms double precision,
  started_wall_at timestamptz not null
);
