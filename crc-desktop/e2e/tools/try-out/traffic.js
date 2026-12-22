'use strict';

/* The try-out's aircraft: who flies, from where, with which plan; and the loop that flies them by what the flight world
   file (crc-sync state/flight-world.json) says each was told. */

const fs = require('fs');
const path = require('path');
const { step } = require('./pilot');
const { FIELD_FT, ramp } = require('./field');

const TICK_S = 1;
/** How much faster than the clock a flight moves, or the taxi and the arrival take most of the try-out. */
const PACE = { ground: 3, air: 3 };
const FT_PER_M = 3.28084;
const KT_PER_MPS = 1.94384;

/** The mission's fixes the plans use: made up, in the approach's and the Center's airspace around Incirlik. */
const FIXES = { KEMER: { lat: 37.2, lon: 34.7 }, ERGEP: { lat: 36.9, lon: 33.6 }, MANAZ: { lat: 36.62, lon: 35.1 },
  TARSU: { lat: 36.92, lon: 34.9 }, DAN: { lat: 37.0, lon: 35.43 }, GAZNI: { lat: 36.9, lon: 36.3 }, MARSA: { lat: 36.5, lon: 37.0 },
  EREN: { lat: 37.4, lon: 36.9 } };

const DEPARTURES = [
  { callsign: 'VIPER11', type: 'F16', dcs: 'F-16C_50', inMin: 5, level: '220', route: 'DCT KEMER DCT ERGEP' },
  { callsign: 'COLT21', type: 'F15', dcs: 'F-15C', inMin: 10, level: '240', route: 'DCT GAZNI DCT EREN' },
  { callsign: 'DUDE31', type: 'A10', dcs: 'A-10C_2', inMin: 15, level: '120', route: 'DCT MANAZ DCT TARSU' },
];

/** Inbounds: where the Center has them, and how many minutes after the start. */
const ARRIVALS = [
  { callsign: 'EAGLE41', type: 'F15', dcs: 'F-15C', afterMin: 0.5, lat: 38.02, lon: 35.3, altFt: 18000, hdg: 175 },
  { callsign: 'HAWG51', type: 'A10', dcs: 'A-10C_2', afterMin: 5, lat: 37.6, lon: 36.5, altFt: 14000, hdg: 235 },
];

/** Booked when it starts, in seconds from then: one hot already, and the one the second departure flies into. */
const BOOKINGS = [
  ['MOAN', { fromS: -300, toS: 1800, floor: { value: 10000, unit: 'MSL' }, ceiling: { value: 200, unit: 'FL' }, callsigns: ['UZI31'] }],
  ['MOAE', { fromS: 240, toS: 3600, callsigns: ['COLT21'] }],
];

/** A DD1801 for a departure, proposed `inMin` minutes from now. */
function planOf(d, now = Date.now()) {
  const at = new Date(now + d.inMin * 60000);
  const hhmm = String(at.getUTCHours()).padStart(2, '0') + String(at.getUTCMinutes()).padStart(2, '0');
  return { aircraftId: d.callsign, aircraftType: d.type, flightRules: 'I', typeOfFlight: 'M', depAerodrome: 'LTAG', destAerodrome: 'LTAG',
    depTime: hhmm, speedUnit: 'N', speedValue: '0420', levelUnit: 'F', levelValue: d.level, route: d.route, eet: '0100', endurance: '0200',
    submittedBy: { sub: 'try-out', name: 'TRY-OUT' } };
}

/** The world file's active flights by callsign; the last good read when it is being written. */
function worldReader(stateDir) {
  const file = path.join(stateDir, 'flight-world.json');
  let last = {};
  return () => {
    try {
      const { records } = JSON.parse(fs.readFileSync(file, 'utf8'));
      last = Object.fromEntries(records.filter(r => r.callsign && r.life?.state === 'ACTIVE').map(f => [f.callsign, f]));
    } catch (_) { /* not there yet, or half written */ }
    return last;
  };
}

/** Flies everyone once a second. @returns {{ add(spec), stop() }} */
function startTraffic({ dcs, srs, stateDir }) {
  const read = worldReader(stateDir);
  const all = [];
  const show = (ac) => dcs.setUnit({ id: ac.id, name: ac.callsign, player: ac.callsign, type: ac.dcs, lat: ac.lat, lon: ac.lon, altM: ac.altFt / FT_PER_M,
    heading: ac.hdg, speed: ac.kt / KT_PER_MPS });

  function add(spec, over = {}) {
    const stand = all.length;
    all.push({ id: 101 + stand, stand, callsign: spec.callsign, dcs: spec.dcs, ...ramp(stand), altFt: FIELD_FT, hdg: 0, kt: 0, ...over });
  }

  const timer = setInterval(() => {
    const flights = read();
    for (const ac of all) {
      const airborne = ac.altFt > FIELD_FT + 50;
      const pace = airborne ? PACE.air : ac.rolling ? 1 : PACE.ground;
      for (let i = 0; i < pace; i++) step(ac, flights[ac.callsign]?.facts ?? null, FIXES, TICK_S);
      show(ac);
    }
    srs.squawk(Object.fromEntries(all.map(ac => [ac.callsign, flights[ac.callsign]]).filter(([, f]) => f)
      .map(([name, f]) => [name, f.facts.clearance?.values?.code ?? f.beacon]).filter(([, code]) => code)));
  }, TICK_S * 1000);

  return { add, stop: () => clearInterval(timer) };
}

module.exports = { startTraffic, planOf, DEPARTURES, ARRIVALS, BOOKINGS, FIXES };
