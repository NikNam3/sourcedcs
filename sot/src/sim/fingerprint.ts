// Which .miz is loaded: FNV-1a over the theater and three fields of env.mission, read by one Eval (DES-SSOT §6).
// Same mission content, same fingerprint. That is why it cannot tell a restarted .miz from the one still running,
// and why the mission tracker also has mission_start and the clock rule.

export const FINGERPRINT_LUA =
  'return net.lua2json({ sortie = env.mission.sortie, date = env.mission.date, start_time = env.mission.start_time })';

export type FingerprintFields = { sortie?: unknown; date?: unknown; start_time?: unknown };

/** Null when the Eval failed (no fields). An absent field counts as null. */
export function missionFingerprint(theater: string, fields: FingerprintFields | null): string | null {
  if (fields === null) return null;
  const text = JSON.stringify({
    theater,
    sortie: fields.sortie ?? null,
    date: fields.date ?? null,
    start_time: fields.start_time ?? null,
  });
  // FNV-1a, 32 bit: small, dependency-free, and only ever compared for equality.
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return `${theater}:${h.toString(16)}`;
}
