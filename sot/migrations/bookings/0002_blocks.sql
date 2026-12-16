-- A booking has a floor and a ceiling (DES-SSOT-P05-AIRSPACE §5.2, §7). The old bookings had one altitude and cannot
-- become blocks, so their table is set aside unread. The new one continues its ids: a web id `A<n>` is never given
-- twice. The record is the booking without its id, which is the row's; the other columns copy what the rules select by.

alter table sot_bookings.airspace rename to airspace_before_blocks;
alter index sot_bookings.airspace_pkey rename to airspace_before_blocks_pkey;
alter index sot_bookings.airspace_ref_idx rename to airspace_before_blocks_ref_idx;
alter sequence sot_bookings.airspace_id_seq rename to airspace_before_blocks_id_seq;

create table sot_bookings.airspace (
  id bigint generated always as identity primary key,
  theater text not null,
  airspace_id text not null,
  start_utc timestamptz not null,
  end_utc timestamptz not null,
  record jsonb not null
);

create index airspace_ref_idx on sot_bookings.airspace (theater, airspace_id, end_utc);

select setval(pg_get_serial_sequence('sot_bookings.airspace', 'id'), last_value, is_called)
  from sot_bookings.airspace_before_blocks_id_seq;
