// The optional X-SOT-Actor header: the user an app acts for, recorded in the audit row.
// The SOT trusts the app, not the user (DES-SSOT §4 rule 1), so this is a record, never an authorisation.

export type Actor = { sub: string | null; name: string | null };

const FIELDS = new Set(['sub', 'name']);
const MALFORMED = Object.freeze({ error: 'X-SOT-Actor must be {"sub","name"} JSON' });

// A field may be absent or null (unknown); any other non-string value, or an unknown key, is malformed.
export function readActor(header: string | undefined): Actor | { error: string } {
  if (header === undefined) return { sub: null, name: null };
  let parsed: unknown;
  try {
    parsed = JSON.parse(header);
  } catch {
    return MALFORMED;
  }
  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return MALFORMED;
  const fields = parsed as Record<string, unknown>;
  if (Object.keys(fields).some((key) => !FIELDS.has(key))) return MALFORMED;
  const sub = fields['sub'] ?? null;
  const name = fields['name'] ?? null;
  if ((sub !== null && typeof sub !== 'string') || (name !== null && typeof name !== 'string')) return MALFORMED;
  return { sub, name };
}
