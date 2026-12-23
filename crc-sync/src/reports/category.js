'use strict';

// The flight category of a visibility and a ceiling (AIM 7-1-7), the one place it is worked out for the weather page:
//   LIFR  ceiling below 500 ft or visibility below 1 SM
//   IFR   ceiling 500 to below 1,000 ft or visibility 1 to below 3 SM
//   MVFR  ceiling 1,000 to 3,000 ft or visibility 3 to 5 SM
//   VFR   better than that
// (crc-desktop and atobrief colour their own texts in the browser.) Pure.

/**
 * @param {{ sm: number, less: boolean }} visibility field-weather.js's; `less` is below the lowest reportable value
 * @param {number|null} ceilingFt above the field, null for none
 * @returns {'VFR'|'MVFR'|'IFR'|'LIFR'}
 */
function categoryOf({ sm, less }, ceilingFt) {
  const ceiling = ceilingFt ?? Infinity;
  if (less || sm < 1 || ceiling < 500) return 'LIFR';
  if (sm < 3 || ceiling < 1000) return 'IFR';
  if (sm <= 5 || ceiling <= 3000) return 'MVFR';
  return 'VFR';
}

module.exports = { categoryOf };
