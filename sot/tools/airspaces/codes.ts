// The code an old airspace id becomes (DES-SSOT-P05-AIRSPACE §7): a suggestion for the maintainer, who checks the list,
// and the check of the list that comes back.

import { isCode } from '../../src/domains/airspaces/fields.ts';
import { areaKey, carrierOf, type Obj, type SourceArea } from './read-board.ts';

/** Old id to new code, null for "leave out" and NO_CODE while it has none. */
export type Codes = ReadonlyMap<string, string | null>;

export const NO_CODE = '?';

/** What stands before a number that has no letters (`21`, a restricted area, is `R-21`); a type not here, itself. */
const LETTERS: Readonly<Record<string, string>> = { RESTRICTED: 'R', PROHIBITED: 'P', WARNING: 'W', DANGER: 'D' };

/** The published names of the areas prod holds (the maintainer, 2026-12-16): AIP Türkiye's Incirlik CTR and Adana MTMA. */
const PUBLISHED: Readonly<Record<string, string>> = {
  'Syria/LTAG-CZ': 'INCIRLIK-CTR',
  'Syria/LTAG-RAPCON': 'ADANA-MTMA',
  'Syria/SYRIA-CENTER': 'ANKARA-FIR',
};

export function suggestCode(id: string, type: string | null): string {
  if (isCode(id)) return id;
  const [, letters, rest] = /^([A-Z]*)([0-9].*)$/.exec(id) ?? [];
  const prefix = letters === '' && type !== null ? (LETTERS[type] ?? type) : letters;
  const code = `${prefix ?? ''}-${rest ?? ''}`;
  return isCode(code) ? code : NO_CODE;
}

export function suggestCodes(areas: readonly SourceArea[]): Codes {
  return new Map(
    areas.map((area) => {
      const type = typeof area.definition['type'] === 'string' ? area.definition['type'] : null;
      const key = areaKey(area);
      return [key, carrierOf(area) === null ? (PUBLISHED[key] ?? suggestCode(area.id, type)) : null];
    }),
  );
}

/** The codes file as codes, and everything in it that is not settled. */
export function checkCodes(file: Obj, areas: readonly SourceArea[]): { codes: Codes; faults: string[] } {
  const faults: string[] = [];
  const codes = new Map<string, string | null>();
  const holders = new Map<string, string>();
  for (const area of areas) {
    const key = areaKey(area);
    const code = file[key];
    if (code === undefined) faults.push(`${key}: not in the codes file`);
    else if (code === null) codes.set(key, null);
    else if (code === NO_CODE) faults.push(`${key}: has no code yet`);
    else if (!isCode(code)) faults.push(`${key}: ${JSON.stringify(code)} is not a code`);
    else {
      const holder = holders.get(`${area.theater}/${code}`);
      if (holder !== undefined) faults.push(`${holder}, ${key}: the same code ${code}`);
      holders.set(`${area.theater}/${code}`, key);
      codes.set(key, code);
    }
  }
  const known = new Set(areas.map(areaKey));
  for (const key of Object.keys(file)) if (!known.has(key)) faults.push(`${key}: no such area`);
  return { codes, faults };
}
