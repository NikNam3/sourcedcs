// The service's settings from its environment: where the SOT is and the key it knows this app by, and the hour of the
// daily restart (Zulu, real time). Its only address is the SOT's (tests/only-the-sot.test.ts).

export type Config = { sotUrl: string; sotKey: string; restartHourZ: number };

export function readConfig(env: Readonly<Record<string, string | undefined>>): Config {
  const needed = (name: string): string => {
    const value = env[name];
    if (value === undefined || value === '') throw new Error(`${name} is not set`);
    return value;
  };
  const restartHourZ = Number(env.RESTART_HOUR_Z ?? '6');
  if (!Number.isInteger(restartHourZ) || restartHourZ < 0 || restartHourZ > 23) {
    throw new Error('RESTART_HOUR_Z must be a whole hour, 0 to 23');
  }
  return { sotUrl: needed('SOURCEDCS_SOT_URL'), sotKey: needed('SOT_KEY_WEATHER'), restartHourZ };
}
