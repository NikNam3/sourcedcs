'use strict';

// The aircraft of an air wing as the deck knows them. Pure.
//   TYPES      code -> { dcs: what DCS calls those a player may fly, shown: the DCS object a cold one is, of the DCS `category`, isWide: it needs the spot beside it too,
//              isFlown: by pilots or crc-sync, so it is launched (the others only stand there),
//              halfWidthM: with its wings folded, halfSpreadM: with them open }
//   typeOf(dcsType)   the code, or null: no aircraft of a wing (the recovery tanker is none: it is flown by crc-sync itself)

const TYPES = Object.freeze({
  FA18: { dcs: /^F\/?A-18/, shown: 'FA-18C_hornet', category: 'Planes', isWide: false, isFlown: true, halfWidthM: 4.2, halfSpreadM: 6.7 },
  F14: { dcs: /^F-14/, shown: 'F-14B', category: 'Planes', isWide: true, isFlown: true, halfWidthM: 5.1, halfSpreadM: 9.8 },
  E2: { dcs: /^E-2/, shown: 'E-2C', category: 'Planes', isWide: false, halfWidthM: 4.5, halfSpreadM: 12.3 },
  S3: { dcs: /^S-3B$/, shown: 'S-3B', category: 'Planes', isWide: false, isFlown: true, halfWidthM: 4.5, halfSpreadM: 10.5 },
  H60: { dcs: /^SH-60/, shown: 'SH-60B', category: 'Helicopters', isWide: false, halfWidthM: 3.5, halfSpreadM: 8.2 },
});

const typeOf = (dcsType) => Object.keys(TYPES).find(code => TYPES[code].dcs.test(dcsType ?? '')) ?? null;

module.exports = { TYPES, typeOf };
