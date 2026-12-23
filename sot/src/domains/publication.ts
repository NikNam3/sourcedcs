// Where a published record is from: the publication's short name and the AIRAC date (domains points and charts).

const SOURCE_RE = /^[A-Z][A-Z0-9-]{1,19}$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isSource(value: unknown): value is string {
  return typeof value === 'string' && SOURCE_RE.test(value);
}

export function isCycleDate(value: unknown): value is string {
  if (typeof value !== 'string' || !DATE_RE.test(value)) return false;
  const at = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(at.getTime()) && at.toISOString().startsWith(value);
}
