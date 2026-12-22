// The checks the weather documents are built from (documents.ts): each reads one value at a path and gives it back typed,
// or throws Bad naming the path, which `checked` turns into the 400's detail. A record is rebuilt from its checked
// fields; a key that is not in the shape is refused.

export class Bad extends Error {}

export type Check<T> = (value: unknown, at: string) => T;

export function checked<T>(check: Check<T>, value: unknown): { ok: true; value: T } | { ok: false; detail: string } {
  try {
    return { ok: true, value: check(value, 'value') };
  } catch (error) {
    if (error instanceof Bad) return { ok: false, detail: error.message };
    throw error;
  }
}

export const number =
  (min: number, max: number): Check<number> =>
  (value, at) => {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) {
      throw new Bad(`${at} must be a number from ${String(min)} to ${String(max)}`);
    }
    return value;
  };

/** A time as whole milliseconds since the epoch. */
export const instant: Check<number> = (value, at) => {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) {
    throw new Bad(`${at} must be a time in whole ms`);
  }
  return value;
};

export const text =
  (max: number, pattern = /^/): Check<string> =>
  (value, at) => {
    if (typeof value !== 'string' || value.length > max || !pattern.test(value)) {
      throw new Bad(`${at} must be text of at most ${String(max)} characters in its form`);
    }
    return value;
  };

export const oneOf =
  <T extends string>(...options: readonly T[]): Check<T> =>
  (value, at) => {
    const found = options.find((option) => option === value);
    if (found === undefined) throw new Bad(`${at} must be one of ${options.join(', ')}`);
    return found;
  };

export const orNull =
  <T>(check: Check<T>): Check<T | null> =>
  (value, at) =>
    value === null ? null : check(value, at);

export const listOf =
  <T>(check: Check<T>, min: number, max: number): Check<T[]> =>
  (value, at) => {
    if (!Array.isArray(value) || value.length < min || value.length > max) {
      throw new Bad(`${at} must be a list of ${String(min)} to ${String(max)}`);
    }
    return value.map((one, i) => check(one, `${at}[${String(i)}]`));
  };

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export const shape =
  <T extends object>(fields: { [K in keyof T]: Check<T[K]> }): Check<T> =>
  (value, at) => {
    if (!isObject(value)) throw new Bad(`${at} must be an object`);
    const stray = Object.keys(value).find((key) => !Object.hasOwn(fields, key));
    if (stray !== undefined) throw new Bad(`${at} has an unknown key ${stray}`);
    const entries = Object.entries<Check<unknown>>(fields);
    return Object.fromEntries(entries.map(([key, check]) => [key, check(value[key], `${at}.${key}`)])) as T;
  };
