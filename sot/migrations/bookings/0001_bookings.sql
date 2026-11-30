-- The bookings domain's table (DES-SSOT-P04 §5.1): every airspace booking, past ones included. The record is the
-- booking without its id, which is the row's. The other columns copy the record's fields the conflict rule reads.

create schema sot_bookings;

create table sot_bookings.airspace (
  id bigint generated always as identity primary key,
  theater text not null,
  airspace_id text not null,
  altitude_ft int not null,
  start_utc timestamptz not null,
  end_utc timestamptz not null,
  record jsonb not null
);

create index airspace_ref_idx on sot_bookings.airspace (theater, airspace_id, end_utc);
