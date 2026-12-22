'use strict';
// The renderer's radios as SRS radio slots, and back (pure; ADR 0158 §1, §4; S-RADIO-1 RQ5, RQ13).
//
// SRS knows a client's radios as numbered slots; the renderer knows them by radio identity
// (`POSITION:<positionId>:UHF`, `GUARD:VHF`, `MANUAL:<id>`, docs/parallel/radio/README.md). Radios on the same
// frequency and modulation share one slot (two radios on 243.000 AM are one SRS radio), and a received packet maps
// back to every radio of its slot. There are as many slots as distinct channels: a slot's `key` is what
// connection-pool.js spreads over the SRS connections, eleven to each (docs/adr/0195).

const { Modulation } = require('./sync-message');

/**
 * Two frequencies closer than this are the same channel. It is SRS's own closeness test as remembered from
 * RadioBase.FreqCloseEnough (500 Hz); not confirmed against the source (docs/wip/RADIO-CORE.md). The closest real
 * channel spacing, 8.33 kHz, is far wider.
 */
const MATCH_TOLERANCE_HZ = 500;

/** A channel name is tuned literally (122.105 goes out as 122 105 000 Hz): SRS and DCS do no 8.33 conversion. */
const mhzToHz = (mhz) => Math.round(Number(mhz) * 1e6);

/** The modulations a radio here may have: AM, FM for manual radios (S-RADIO-2 RQ18), and the intercom (H183). */
const MODULATIONS = Object.freeze({ AM: Modulation.AM, FM: Modulation.FM, INTERCOM: Modulation.INTERCOM });

/**
 * The intercom radio's frequency: client.py's make_radio(100.0). SRS routes intercom by unit id, not frequency. There
 * is at most one, it comes first in its connection as client.py puts it, and it is never part of a transmission on other
 * radios (H183).
 */
const INTERCOM_HZ = 100;
const INTERCOM_KEY = 'INTERCOM';

const sameChannel = (s, hz, modulation) => Math.abs(s.hz - hz) < MATCH_TOLERANCE_HZ && s.modulation === modulation;

/**
 * @param {Array<{id:string, mhz:number, modulation?:string, label?:string}>} radios
 * @returns {{slots:Array<{key:string, radioIds:string[], hz:number, modulation:number, name:string}>, invalid:string[]}}
 */
function buildSlots(radios) {
  const slots = [], invalid = [];
  const seen = new Set();
  for (const r of radios || []) {
    if (!r || typeof r.id !== 'string' || seen.has(r.id)) continue;
    seen.add(r.id);
    const modulation = MODULATIONS[String(r.modulation || 'AM').toUpperCase()];
    if (modulation === Modulation.INTERCOM) {
      if (slots.some(s => s.modulation === Modulation.INTERCOM)) { invalid.push(r.id); continue; }
      slots.unshift({ key: INTERCOM_KEY, radioIds: [r.id], hz: INTERCOM_HZ, modulation, name: r.label || 'intercom' });
      continue;
    }
    const hz = mhzToHz(r.mhz);
    if (!(hz > 0) || modulation === undefined) { invalid.push(r.id); continue; }
    const shared = slots.find(s => sameChannel(s, hz, modulation));
    if (shared) { shared.radioIds.push(r.id); continue; }
    slots.push({ key: `${hz}/${modulation}`, radioIds: [r.id], hz, modulation, name: r.label || r.id });
  }
  return { slots, invalid };
}

/** The slots of one connection, for the keys it is tuned to and in their order, the intercom first. */
function slotsOf(slots, keys) {
  const byKey = new Map(slots.map(s => [s.key, s]));
  const own = keys.map(k => byKey.get(k)).filter(Boolean);
  const intercom = own.filter(s => s.modulation === Modulation.INTERCOM);
  return [...intercom, ...own.filter(s => s.modulation !== Modulation.INTERCOM)];
}

/**
 * The radios a received packet is heard on: every radio of a slot tuned to one of its frequencies with the same
 * modulation. An encrypted segment (encryption != 0) is not heard: this client has no keys.
 */
function matchRadioIds(slots, frequencies, modulations, encryptions) {
  const out = [];
  for (const s of slots) {
    for (let i = 0; i < frequencies.length; i++) {
      if (encryptions && encryptions[i]) continue;
      if (sameChannel(s, frequencies[i], modulations[i])) { out.push(...s.radioIds); break; }
    }
  }
  return out;
}

/**
 * What a transmission on these radios carries: one entry per slot that holds one of them (ADR 0158 §4: a group
 * transmits as one packet stream with every frequency of the group). Radios with no slot are left out, and so is the
 * intercom when any other radio is named.
 */
function txChannels(slots, radioIds) {
  const want = new Set(radioIds);
  // The intercom goes out alone or not at all: never in the packets of a group (H183).
  const others = slots.some(s => s.modulation !== Modulation.INTERCOM && s.radioIds.some(id => want.has(id)));
  if (others) for (const s of slots) if (s.modulation === Modulation.INTERCOM) for (const id of s.radioIds) want.delete(id);
  const frequencies = [], modulations = [], encryptions = [], used = [];
  for (const s of slots) {
    const mine = s.radioIds.filter(id => want.has(id));
    if (!mine.length) continue;
    frequencies.push(s.hz); modulations.push(s.modulation); encryptions.push(0); used.push(...mine);
  }
  return { frequencies, modulations, encryptions, radioIds: used };
}

/** Of one connection's slots, the one SRS should show as selected (`radioIndex`): the first transmitting radio's, else 0. */
function selectedSlot(slots, radioIds) {
  const i = slots.findIndex(s => s.radioIds.some(id => radioIds.includes(id)));
  return i < 0 ? 0 : i;
}

module.exports = { MATCH_TOLERANCE_HZ, MODULATIONS, INTERCOM_HZ, mhzToHz, buildSlots, slotsOf, matchRadioIds, txChannels, selectedSlot };
