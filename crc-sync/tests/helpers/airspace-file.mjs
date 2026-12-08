// The text of an efsp-airspaces.json a test or tool writes: the theaters' standing lists (docs/adr/0098 §10). There is
// no fallback Facility: outside every JURISDICTION area is nobody's, Class G (STATE-MODEL-PLAN-S2 Task 16).
//
//   fs.writeFileSync(file, airspaceFile({ theaters: {} }));
//   fs.writeFileSync(file, airspaceFile({ theaters: { Test: [MOA] } }));

/**
 * @param {{theaters: Object<string, object[]>}} o
 * @returns {string}
 */
export function airspaceFile({ theaters, ...rest } = {}) {
  if (Object.keys(rest).length) throw new Error(`airspaceFile: unknown option ${Object.keys(rest)[0]} (there is no fallback Facility)`);
  if (theaters === undefined || theaters === null || typeof theaters !== 'object' || Array.isArray(theaters)) {
    throw new Error('airspaceFile: theaters is required (an object keyed by theater)');
  }
  return JSON.stringify({ ...theaters });
}
