// How the SOT logs an error it did not expect: its name and its stack frames, never its message. A message (a
// domain's TypeError, a subscriber's failure on a payload) may quote values from a request body.

// `<name>` then the stack's `    at …` lines; the first line of a V8 stack is `<name>: <message>` and is dropped.
export function describeError(error: unknown): string {
  const name = error instanceof Error ? error.name : typeof error;
  if (!(error instanceof Error) || typeof error.stack !== 'string') return name;
  const frames = error.stack.split('\n').filter((line) => /^\s+at /.test(line));
  return frames.length === 0 ? name : `${name}\n${frames.join('\n')}`;
}
