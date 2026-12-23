// Airspace records the airspace and booking tests build on: one valid sender's record of each kind, and the two
// Incirlik control areas as crc-sync shipped them, their limits with units.

import type { Area, Geometry, Jurisdiction, Route } from '../../src/domains/airspaces/validate.ts';

export const BOX: Geometry = {
  source: 'POLYGON',
  points: [
    [36, 36],
    [36, 37],
    [37, 37],
    [37, 36],
  ],
};

export const MOAE: Area = {
  airspaceId: 'MOAE',
  theater: 'Syria',
  kind: 'AREA',
  name: 'MOA East',
  controllingPositionId: 'CTR',
  sourceText: null,
  type: 'MOA',
  usingPositionId: null,
  floor: { value: 5000, unit: 'MSL' },
  ceiling: { value: 250, unit: 'FL' },
  geometry: BOX,
  boundaryExempt: false,
  permanent: false,
  workingFrequencyMhz: 251,
};

export const VR1: Route = {
  airspaceId: 'VR-101',
  theater: 'Syria',
  kind: 'ROUTE',
  name: 'Low route',
  controllingPositionId: 'CTR',
  sourceText: null,
  type: 'VR',
  usingPositionId: 'OPS',
  legs: [
    {
      fix: { name: 'A', lat: 36, lon: 36 },
      floor: { value: 500, unit: 'AGL' },
      ceiling: { value: 3000, unit: 'MSL' },
      widthNm: 4,
    },
    { fix: { name: 'B', lat: 36.5, lon: 36.5 }, floor: null, ceiling: null, widthNm: null },
  ],
  defaultWidthNm: 5,
  workingFrequencyMhz: null,
};

export const CZ: Jurisdiction = {
  airspaceId: 'LTAG-CZ',
  theater: 'Syria',
  kind: 'JURISDICTION',
  name: 'Incirlik CZ',
  controllingPositionId: 'LC',
  sourceText: null,
  ownerPositionIds: ['LC', 'GC'],
  airspaceClass: 'D',
  vfrService: null,
  floor: null,
  ceiling: { value: 3000, unit: 'MSL' },
  geometry: {
    source: 'CIRCLE',
    centre: { lat: 37.003333, lon: 35.425 },
    radiusNm: 5,
    cut: { from: [36.985, 35.323611], to: [37.075556, 35.476944] },
  },
  excludes: [],
};

export const RAPCON: Jurisdiction = {
  ...CZ,
  airspaceId: 'LTAG-RAPCON',
  name: 'Incirlik RAPCON',
  controllingPositionId: 'AP',
  ownerPositionIds: ['AP', 'PAR'],
  airspaceClass: null,
  vfrService: 'IFR_SEPARATED',
  ceiling: { value: 280, unit: 'FL' },
  geometry: { source: 'CIRCLE', centre: { lat: 36.998889, lon: 35.433056 }, radiusNm: 50, cut: null },
  excludes: ['LTAG-CZ'],
};
