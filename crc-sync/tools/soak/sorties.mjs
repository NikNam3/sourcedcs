// The squadron's own aircraft: one after another they appear at Incirlik, squawk the code on their strip a little late, take
// off, fly a racetrack, land and leave. Callsigns come from a small pool and every sortie is a new DCS unit, so a strip that
// binds to the callsign or the code of an earlier sortie shows. What a strip says besides its code does not move them.
const CALLSIGNS = ['VIPER', 'COLT', 'DUDE', 'HAWG'].flatMap(n => [`${n}11`, `${n}12`, `${n}21`]);
const HOME = { lat: 37.0, lon: 35.42 };
const FIELD_M = 70;
const TOP_M = 6000;
const CLIMB_M_S = 20;
const SPEED_M_S = 180;
const LEG_S = 300;
const M_PER_DEG = 111320;
const TAXI_S = 300;
const LEAVE_S = 60;
const NO_CODE = '2000';

/**
 * @param {{ world, random, everyMin: number, flyMin: number }} d
 */
export function createSorties({ world, random, everyMin, flyMin }) {
  const flying = new Map(); // callsign -> sortie
  let nextUnit = 1000;
  let nextAt = 0;
  const s = { flown: 0, all: () => [...flying.values()] };

  /** A callsign not in use for a new sortie that is due now, or null. */
  s.due = () => {
    if (Date.now() < nextAt) return null;
    const free = CALLSIGNS.filter(c => !flying.has(c));
    if (free.length === 0) return null;
    nextAt = Date.now() + random.between(0.5, 1.5) * everyMin * 60000;
    return random.pick(free);
  };

  s.launch = (callsign, flightId) => {
    flying.set(callsign, { callsign, flightId, unit: ++nextUnit, bornAt: Date.now(), ...HOME, alt: FIELD_M, heading: 53, code: NO_CODE, codeAt: 0, nextCode: null });
    s.flown += 1;
  };

  /** Its strip: the one it began with, or the one it got when its formation broke up (flight/effects/split-record.js). */
  function stripOf(a) {
    const { flights } = world.app.flight.store.world();
    const isActive = (f) => f?.life.state === 'ACTIVE';
    if (!isActive(flights[a.flightId])) a.flightId = Object.values(flights).find(f => isActive(f) && f.callsign === a.callsign && f.planRef === null)?.id ?? a.flightId;
    return flights[a.flightId];
  }

  /** The pilot dials what the strip says, 5 to 20 seconds after it says so. */
  function dial(a) {
    const strip = stripOf(a);
    const code = strip?.facts.clearance?.values?.code ?? strip?.beacon ?? null;
    if (code !== null && code !== a.nextCode) { a.nextCode = code; a.codeAt = Date.now() + random.between(5, 20) * 1000; }
    if (a.nextCode !== null && a.code !== a.nextCode && Date.now() >= a.codeAt) a.code = a.nextCode;
    world.squawks.set(a.callsign, a.code);
  }

  function move(a, dt) {
    const age = (Date.now() - a.bornAt) / 1000 - TAXI_S;
    const left = flyMin * 60 - age;
    const airborne = age > 0 && left > 0;
    const wasAlt = a.alt;
    a.alt = airborne ? Math.min(TOP_M, FIELD_M + age * CLIMB_M_S, FIELD_M + left * CLIMB_M_S) : FIELD_M;
    a.speed = airborne ? SPEED_M_S : 0;
    a.climb = (a.alt - wasAlt) / dt;
    if (airborne) {
      a.heading = Math.floor(age / LEG_S) % 2 ? 233 : 53;
      const rad = a.heading * Math.PI / 180;
      a.lat += Math.cos(rad) * SPEED_M_S * dt / M_PER_DEG;
      a.lon += Math.sin(rad) * SPEED_M_S * dt / (M_PER_DEG * Math.cos(a.lat * Math.PI / 180));
    }
    return left > -LEAVE_S;
  }

  /** `dt` seconds pass for all of them. @returns the sorties that left */
  s.fly = (dt) => {
    const left = [];
    for (const a of s.all()) {
      dial(a);
      if (!move(a, dt)) {
        flying.delete(a.callsign);
        world.squawks.delete(a.callsign);
        world.dcs.emit('gone', a.unit);
        left.push(a);
        continue;
      }
      world.dcs.emit('unit', { id: a.unit, name: `${a.callsign} jet`, callsign: a.callsign, player: a.callsign, type: 'F-16C_50', coalition: 3,
        category: 1, lat: a.lat, lon: a.lon, alt: a.alt, heading: a.heading, course: a.heading, groundSpeed: a.speed, verticalSpeed: a.climb,
        group: a.unit, numberInGroup: 1 });
    }
    return left;
  };
  return s;
}
