-- The charts domain (docs/adr/0202): one row per drawn chart, keyed <theater>/<name>. The record is the chart's kind,
-- source, AIRAC date and GeoJSON (domains/charts/validate.ts).

create schema sot_charts;

create table sot_charts.charts (
  key text primary key,
  record jsonb not null
);
