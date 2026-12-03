// The text of an efsp-airspaces.json a test or tool writes (docs/adr/0172 §5, DES-ROLES §4.3): the jurisdiction fallback
// Facility and the theaters' standing lists. Both are required: there is no default Facility.
//
//   fs.writeFileSync(file, airspaceFile({ fallbackFacility: 'CENTER', theaters: {} }));
//   fs.writeFileSync(file, airspaceFile({ fallbackFacility: null, theaters: { Test: [MOA] } }));

/**
 * @param {{fallbackFacility: string|null, theaters: Object<string, object[]>}} o
 * @returns {string}
 */
export function airspaceFile({ fallbackFacility, theaters } = {}) {
  if (fallbackFacility === undefined) throw new Error('airspaceFile: fallbackFacility is required (a Facility id or null)');
  if (theaters === undefined || theaters === null || typeof theaters !== 'object' || Array.isArray(theaters)) {
    throw new Error('airspaceFile: theaters is required (an object keyed by theater)');
  }
  return JSON.stringify({ fallbackFacility, ...theaters });
}
