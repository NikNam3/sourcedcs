'use strict';

// The aircraft of an air wing as the deck knows them. Pure.
//   TYPES      code -> { dcs: what DCS calls those a player may fly, shown: the DCS object a cold one is, isWide: it needs the spot beside it too }
//   typeOf(dcsType)   the code, or null: no aircraft of a wing (the recovery tanker is none: it is flown by crc-sync itself)

const TYPES = Object.freeze({
  FA18: { dcs: /^F\/?A-18/, shown: 'FA-18C_hornet', isWide: false },
  F14: { dcs: /^F-14/, shown: 'F-14B', isWide: true },
  E2: { dcs: /^E-2/, shown: 'E-2C', isWide: false },
  S3: { dcs: /^S-3B$/, shown: 'S-3B', isWide: false },
  H60: { dcs: /^SH-60/, shown: 'SH-60B', isWide: false },
});

const typeOf = (dcsType) => Object.keys(TYPES).find(code => TYPES[code].dcs.test(dcsType ?? '')) ?? null;

module.exports = { TYPES, typeOf };
