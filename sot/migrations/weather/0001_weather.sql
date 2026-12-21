-- The weather domain's table (V26-PLAN-4A step 2, ADR 0188): one row per DCS cloud preset, keyed by the preset's
-- name (Preset7). The record is the fields of domains/weather/validate.ts.

create schema sot_weather;

create table sot_weather.cloud_presets (
  key text primary key,
  record jsonb not null
);
