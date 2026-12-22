// What the SOT reads from env.mission at every load, in one Eval (DES-SSOT §6, V26-PLAN-4A step 1): the three
// fields of the mission fingerprint (fingerprint.ts) and the mission's weather (sim/weather/). The weather is not part
// of the fingerprint.

export const LOAD_LUA =
  'return net.lua2json({ sortie = env.mission.sortie, date = env.mission.date, start_time = env.mission.start_time, ' +
  'weather = env.mission.weather })';

export type LoadFields = { sortie?: unknown; date?: unknown; start_time?: unknown; weather?: unknown };
