-- The weapons domain's tables (DES-SSOT-P05 §5.1), one per item: names keyed by DCS CLSID (item all), the squadron's
-- loadout codes (item codes) and the DCS weapon names they are looked up by (item dcs-names). The records are the
-- fields of domains/weapons/validate.ts. The index serves the codes delete rule.

create schema sot_weapons;

create table sot_weapons.names (
  key text primary key,
  record jsonb not null
);

create table sot_weapons.codes (
  key text primary key,
  record jsonb not null
);

create table sot_weapons.dcs_names (
  key text primary key,
  record jsonb not null
);

create index dcs_names_code on sot_weapons.dcs_names ((record->>'code'));
