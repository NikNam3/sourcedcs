// The one name pattern for app ids, domain names and item names: lower-case letters and digits in words joined by
// single hyphens. A name with `~`, `,`, `=` or `.` would break the stream cursor (`<epoch>~<topic>=<seq>,…`) or
// let two (domain, item) pairs share a topic `<domain>.<item>`.

export const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export function isName(value: string): boolean {
  return NAME.test(value);
}
