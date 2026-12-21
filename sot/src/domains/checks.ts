// The small record checks more than one domain uses: a checked value or the refusal's detail, and the tests on a
// record's fields. A domain's own rules stay in its folder; only these generic pieces live here.

export type Checked<T> = { ok: true; value: T } | { ok: false; detail: string };

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function isText(value: unknown): value is string {
  return typeof value === 'string' && value !== '';
}

export function isInteger(value: unknown, min: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min;
}

export function fail(detail: string): { ok: false; detail: string } {
  return { ok: false, detail };
}

/** The refusal's detail for the first key of `record` not in `keys`, or undefined. */
export function unknownKey(record: Record<string, unknown>, keys: readonly string[]): string | undefined {
  const extra = Object.keys(record).find((name) => !keys.includes(name));
  return extra === undefined ? undefined : `record has an unknown key ${extra}`;
}
