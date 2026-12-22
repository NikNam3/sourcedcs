-- The weather domain's single-value items (docs/superpowers/specs/2026-12-22-dynamic-weather-design.md §5): one row
-- per item, its latest value and when it was stored.

create table sot_weather.documents (
  item text primary key,
  value jsonb not null,
  stored_at timestamptz not null
);
