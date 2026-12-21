-- The mission's weather (V26-PLAN-4A step 1, ADR 0188): a single row, the weather of the mission it was read for,
-- replaced at every load that reads a different one. `weather` is the parsed env.mission.weather (sim/weather/
-- mission-weather.ts); when it could not be read, `problem` says why and `weather` is null.

create table sot_sim.weather (
  one_row boolean primary key default true check (one_row),
  mission_id text not null,
  weather jsonb,
  problem text,
  read_wall_at timestamptz not null,
  check ((weather is null) <> (problem is null))
);
