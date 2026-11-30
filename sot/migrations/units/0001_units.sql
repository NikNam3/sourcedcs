-- The units domain's table (DES-SSOT-P05 §5.1): one row per unit type, keyed by <kind>/<name> (SAM/SA-5). The record
-- is the type's fields for its kind (domains/units/validate.ts). The unique index backs the SAM priority rule.

create schema sot_units;

create table sot_units.units (
  key text primary key,
  record jsonb not null
);

create unique index units_sam_priority on sot_units.units ((record->'priority')) where record->>'kind' = 'SAM';
