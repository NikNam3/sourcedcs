// The shape of every read the SOT answers (DES-SSOT §4): a value with the time it was true, or
// NONE with an UPPER_SNAKE reason. The SOT never fills a gap with a default.

export type Answer<T> = { state: 'OK'; value: T; asOf: string } | { state: 'NONE'; reason: string };

const REASON = /^[A-Z][A-Z0-9_]*$/;

export function ok<T>(value: T, asOf: Date): Answer<T> {
  return { state: 'OK', value, asOf: asOf.toISOString() };
}

export function none(reason: string): Answer<never> {
  if (!REASON.test(reason)) {
    throw new TypeError(`An Answer's reason is an UPPER_SNAKE code, got ${JSON.stringify(reason)}`);
  }
  return { state: 'NONE', reason };
}
