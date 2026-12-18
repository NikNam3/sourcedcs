// What the openAIP fetch asks for (docs/wip/DES-OPENAIP.md §2): one request per country of a theater, only the Center
// airspace types, only the fields the import reads. Pure. openAIP's credits are limited, so a request is built here
// once and never sent twice; fetch.ts sends them.

/** openAIP's airspace list. The key goes in the `x-openaip-api-key` header, never in the URL. */
export const AIRSPACES_URL = 'https://api.core.openaip.net/api/airspaces';
export const KEY_HEADER = 'x-openaip-api-key';

/** The most items one page may hold (openAIP's own default and the most it gives). */
export const PAGE_LIMIT = 1000;

/** Center airspace (openAIP's type codes): FIR, UIR, CTA, ACC sector, FIS sector, LTA, UTA. */
export const CENTER_TYPES: readonly number[] = [10, 11, 26, 27, 33, 34, 35];

/** The fields the import reads (§3); the rest is not downloaded. */
export const FIELDS: readonly string[] = [
  '_id',
  'name',
  'type',
  'icaoClass',
  'country',
  'upperLimit',
  'lowerLimit',
  'upperLimitMax',
  'lowerLimitMin',
  'geometry',
  'frequencies',
  'remarks',
  'updatedAt',
];

/** The countries whose airspace touches a theater's map (ISO 3166-1 alpha-2). */
export const THEATER_COUNTRIES: Readonly<Record<string, readonly string[]>> = {
  Syria: ['TR', 'CY', 'LB', 'SY', 'IL', 'JO', 'IQ', 'EG', 'GR'],
};

export type Request = { country: string; page: number; url: string };

/** One page of one country's Center airspace; `updatedAfter` (ISO time) asks only for what changed since. */
export function requestFor(country: string, page: number, updatedAfter?: string): Request {
  const query = new URLSearchParams({
    country,
    page: String(page),
    limit: String(PAGE_LIMIT),
    fields: FIELDS.join(','),
  });
  for (const type of CENTER_TYPES) query.append('type', String(type));
  if (updatedAfter !== undefined) query.set('updatedAfter', updatedAfter);
  return { country, page, url: `${AIRSPACES_URL}?${query.toString()}` };
}

/**
 * The first page of every country of `theater`, or of `only` among them (a fetch that adds countries spends nothing on
 * those already fetched); null for a theater with no country list, or a country not on it.
 */
export function firstRequests(theater: string, updatedAfter?: string, only?: readonly string[]): Request[] | null {
  const countries = THEATER_COUNTRIES[theater];
  if (countries === undefined || (only !== undefined && !only.every((c) => countries.includes(c)))) return null;
  return (only ?? countries).map((country) => requestFor(country, 1, updatedAfter));
}

/** `Syria-20261218T1650Z.json`: one file per fetch, in UTC, never overwritten. */
export function cacheFileName(theater: string, at: Date): string {
  const stamp = at
    .toISOString()
    .replace(/[-:]/g, '')
    .replace(/\d\d\.\d{3}Z$/, 'Z');
  return `${theater}-${stamp}.json`;
}

export type Page = { page: number; totalPages: number; totalCount: number; items: Record<string, unknown>[] };

const isObj = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null && !Array.isArray(x);
const isCount = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0;

/**
 * An answer as a page, or why it cannot be one. An item of a type not asked for means openAIP ignored the type filter,
 * and every further page would spend credits on airspace the import does not read; one of another country likewise.
 */
export function readPage(body: unknown, asked: Request): { page: Page } | { problem: string } {
  if (!isObj(body) || !Array.isArray(body['items'])) return { problem: 'the answer has no items list' };
  const { page, totalPages, totalCount, items } = body;
  if (!isCount(page) || !isCount(totalPages) || !isCount(totalCount))
    return { problem: 'the answer has no page counts' };
  if (page !== asked.page) return { problem: `page ${String(page)} came for page ${String(asked.page)}` };
  if (!items.every(isObj)) return { problem: 'an item is not an object' };
  const typed = items.filter((item) => !CENTER_TYPES.includes(item['type'] as number));
  if (typed.length > 0)
    return { problem: `${String(typed.length)} items of types not asked for: the type filter was not applied` };
  const elsewhere = items.filter((item) => !countriesOf(item['country']).includes(asked.country));
  if (elsewhere.length > 0)
    return { problem: `${String(elsewhere.length)} items not of ${asked.country}: the country filter was not applied` };
  return { page: { page, totalPages, totalCount, items } };
}

/** openAIP gives a country code or a list of them. */
const countriesOf = (x: unknown): unknown[] => (Array.isArray(x) ? x : [x]);

/** The response headers that may say how many requests are left, for the report: openAIP does not publish its limits. */
export function rateHeaders(headers: Headers): Record<string, string> {
  return Object.fromEntries(
    [...headers.entries()].filter(([name]) => /rate|limit|quota|credit|retry|remaining/i.test(name)),
  );
}
