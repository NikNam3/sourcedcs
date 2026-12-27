'use strict';

// What comes back along one bearing of a radar, in decibels for each range bin: noise, the sea near the ship, contacts, land. Pure but for the
// noise. Look: the ship radar captures in NTSB MAR-20/02 fig. 6.
//   floorOf(gain)     what is weaker is not shown
//   createEchoes(bins, { beamDeg, landDb })
//     levelsAt(deg, s) -> Float32Array     `s` { perNm, gain, sea, wind: { fromDeg, kt }, contacts, heightAt(dx, dy) → m or null }

import { bearingOf, milesOf } from './sea-plane.js';

const RAD = Math.PI / 180;
export const floorOf = (gain) => 13 - (gain - 50) * 0.22;
/** How deep an echo is: the pulse length on each range scale, NM. */
const pulseNm = (rangeNm) => (rangeNm <= 1.5 ? 0.012 : rangeNm <= 3 ? 0.025 : rangeNm <= 6 ? 0.045 : rangeNm <= 12 ? 0.06 : 0.1);
const noise = () => 10 * Math.log10(-Math.log(Math.random() + 1e-9) + 1e-3);
/** SEA takes the returns near the ship away. */
const suppressed = (nm, sea) => sea * 0.42 * Math.max(0, 1 - Math.log10(Math.max(0.12, nm) / 0.12) / 1.8);
const strengthOf = (c, nm) => Math.min(56, c.db - 40 * Math.log10(Math.max(0.2, nm) / 6));
const SHORT_NM = 0.13, HORIZON_NM = 26;
/** Farther off only high ground shows over the horizon. */
const hiddenM = (nm) => Math.max(0, (nm / 1.23 - Math.sqrt(130)) ** 2 / 3.28) * (nm > 14 ? 1 : 0);

/** The contacts with their bearing and range, those in reach. */
export const reachable = (contacts) => contacts.map(c => ({ ...c, nm: milesOf(c), deg: bearingOf(c) })).filter(c => c.nm < (c.farNm ?? HORIZON_NM)).map(c => ({ ...c, s: strengthOf(c, c.nm) + (Math.random() - 0.5) * 5 }));
export const isSeen = (c) => c.s > 13;

export function createEchoes(bins, { beamDeg, landDb }) {
  const level = new Float32Array(bins), speck = new Float32Array(bins);

  function sea(deg, { perNm, sea: suppress, wind }, isFresh) {
    const base = 15 + wind.kt * 0.9 + 3.5 * Math.cos((deg - wind.fromDeg) * RAD);
    for (let i = 0; i < bins; i++) {
      const nm = Math.max(0.12, (i + 0.5) / perNm);
      if (i % 2) speck[i] = speck[i - 1];
      else speck[i] = isFresh ? noise() : speck[i] * 0.72 + noise() * 0.28 + 0.4;
      level[i] = nm < SHORT_NM ? 40 : 10 * Math.log10(10 ** ((base - 27 * Math.log10(nm)) / 10) + 1) + speck[i] - suppressed(nm, suppress);
    }
  }
  function contact(deg, c, { perNm, sea: suppress }, floor) {
    const off = ((deg - c.deg + 540) % 360) - 180, db = c.s - 24 * (off / beamDeg) ** 2;
    if (db < floor - 4) return;
    const seen = Math.abs(Math.cos(((c.courseDeg ?? c.deg) - c.deg) * RAD)) * c.lenNm;
    const half = (seen + 0.02 + pulseNm(bins / perNm)) * perNm / 2 + 2.6, mid = c.nm * perNm, cut = suppressed(c.nm, suppress) * 0.5;
    for (let i = Math.max(0, Math.floor(mid - half)); i <= mid + half && i < bins; i++) level[i] = Math.max(level[i], db - cut + 6 * (1 - ((i - mid) / half) ** 2) - 5 + (Math.random() - 0.5) * 5);
  }
  function land(deg, { perNm, heightAt }) {
    const [sin, cos] = [Math.sin(deg * RAD), Math.cos(deg * RAD)];
    let coast = null;
    for (let i = 0; i < bins; i += 2) {
      const nm = i / perNm, m = heightAt(nm * sin, nm * cos);
      if (m === null || m <= hiddenM(nm) + 0.5) continue;
      coast ??= nm;
      const db = landDb + Math.min(44, m * 0.07) + 14 * Math.exp((coast - nm) / 0.8) + 6 - 14 * Math.log10(Math.max(3, nm) / 12) + (Math.random() - 0.5) * 9;
      level[i] = Math.max(level[i], db);
      if (i + 1 < bins) level[i + 1] = Math.max(level[i + 1], db);
    }
  }
  return {
    levelsAt(deg, s, isFresh = true) {
      sea(deg, s, isFresh);
      const floor = floorOf(s.gain);
      for (const c of s.contacts) contact(deg, c, s, floor);
      if (s.heightAt) land(deg, s);
      return level;
    },
  };
}
