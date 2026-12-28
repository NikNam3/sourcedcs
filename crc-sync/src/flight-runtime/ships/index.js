'use strict';

// The ships as DCS shows them, once a second (docs/adr/0223; the measuring itself is pure: src/ship/measured/), and what the flight
// store is told of it. Nothing of this is stored: after a restart it is measured again within seconds.
//   tick()                    looks, then tells; the ticker `ships`, before the world feed's
//   motionOf(ship)            `{ state, … }` (measured/motion.js; LOST too), null while nobody can say: the lookup `shipMotion`
//   positionOf(ship)          `{ lat, lon, headingDeg, courseDeg, kt }`, true: the lookup `shipPosition`
//   finalBearingOf(ship)      the lookup `finalBearing`, magnetic: of the next recovery as it is planned, once she is on it as she
//                             sails; without a plan the course down her landing area while she is on the wind
//   coastNmAt(lat, lon)       the lookup `coastNm` (coast.js)
//   escortsOf(ship)           [{ unit, id, name, type, at, relativeDeg, nm, state, minutes }], those her file names, else the ships of her DCS
//                             group; `state` IN_STATION, MOVING, WAITING (S3), LOST, or null while nobody gives her a station
//   jetsOf(ship)              [{ unit, type, phase, hasLanded, place, courseDeg, h }], every aircraft DCS shows at her; `h` its heading from her bow
//   isMissing(unit)           DCS has not shown it for some seconds, and it showed others (measured/presence.js)
//   formationOf(ship)         FORMED, CHANGING or null
//   observationOf(ship)       the weather where she is (sim/field-weather.js)
//   minimaFor(a, b)           how near two tracks may come at her (measured/minima.js), only when both have a ship aircraft there
//   isLowAtShip(trackId)      a jet with a ship aircraft flies where she allows it to be low

const { frameOf } = require('../../ship/measured/frame.js');
const { stepMotion } = require('../../ship/measured/motion.js');
const { deckAir } = require('../../ship/measured/deck-air.js');
const { createPresence } = require('../../ship/measured/presence.js');
const { stepEscort, formationOf, placeFrom } = require('../../ship/measured/formation.js');
const { goneInputs, aircraftOfUnit } = require('../../ship/measured/inputs.js');
const { minimaOf, isLowAllowed } = require('../../ship/measured/minima.js');
const { runningWindow } = require('../../flight/ship/reads.js');
const { createWorldSend } = require('../world-feed/world-send.js');
const { createCoast } = require('./coast.js');
const { createFinder, measured } = require('./find.js');
const { createJets } = require('./jets.js');

const FRESH_MS = 8_000; // DCS-gRPC looks at a unit that changes nothing every five seconds at most
const LOST = Object.freeze({ state: 'LOST' });

/**
 * @param {object} d
 * @param {object} d.directory  @param {object} d.store the flight store  @param {{ clears, getAll() }} d.trackStore
 * @param {{ grid }|null} d.terrainStore  @param {() => object|null} d.weather sim.weather's value
 * @param {(place: { lat, lon, elevM }) => object|null} d.observationAt  @param {(lat, lon) => number|null} d.convergenceAt
 * @param {(trueDeg, lat, lon) => number|null} [d.toMagnetic]
 * @param {(ship: string) => Map<number, { lat, lon, minutes, isWaiting }>|null} [d.stationsOf] where each escort belongs, by DCS unit (steering/index.js)
 * @param {(ship: string) => { finalDeg, isOnIt }|null} [d.comingFinal] the next recovery's as it is planned (steering/index.js)
 * @param {{ now() }} d.wallClock  @param {{ warn }} d.log
 */
function createShips({ directory, store, trackStore, terrainStore, weather, observationAt, convergenceAt, toMagnetic = () => null, stationsOf = () => null, comingFinal = () => null, wallClock, log }) {
  const presence = createPresence();
  const finder = createFinder({ directory, log });
  const measuredOf = (track) => measured(track, convergenceAt);
  const jets = createJets({ measuredOf, jetsOf: finder.jetsOf });
  const sender = createWorldSend({ store, log });
  const known = new Map(); // ship -> { unit, motion, isLost, at: her place now or null, escorts: Map unit -> escort }
  let clears = null;

  function lookAtEscorts(ship, was, her, at, tracks) {
    const stations = stationsOf(ship);
    const now = new Map([...was].map(([unit, e]) => [unit, { ...e, at: null, state: presence.isMissing(unit) ? 'LOST' : e.state }])); // `at` only of one seen now
    for (const track of finder.escortsOf(ship, her, tracks)) {
      const unit = Number(track.id);
      const station = stations?.get(unit) ?? null;
      const state = stepEscort(was.get(unit)?.state ?? null, station ? placeFrom(station, track).nm : null);
      const { lat, lon, headingDeg, kt } = measuredOf(track);
      now.set(unit, { unit, id: finder.escortIdOf(ship, track), name: track.name, type: track.type, ...placeFrom(at, track),
        at: headingDeg === null || kt === null ? null : { lat, lon, headingDeg, kt },
        state: state === 'MOVING' && station.isWaiting ? 'WAITING' : state, minutes: station ? (state === 'IN_STATION' ? 0 : station.minutes ?? null) : null });
    }
    return now;
  }

  /** One ship this second: what is known of her, and what her jets are measured against (null: she is not there). */
  function lookAt(ship, tracks, now) {
    const was = known.get(ship);
    const her = finder.trackOf(ship, tracks);
    const at = her ? measuredOf(her) : null;
    if (!at || at.headingDeg === null || at.kt === null) {
      const isLost = finder.isNowhere(ship, tracks) && presence.isMissing(was?.unit ?? null);
      known.set(ship, { ...(was ?? { unit: null, motion: null, escorts: new Map() }), at: null, isLost });
      return null;
    }
    const place = { ...at, courseDeg: at.courseDeg ?? at.headingDeg };
    const same = was?.unit === at.unit ? was : null;
    const world = store.world();
    const deck = directory.deckOf(ship);
    const motion = stepMotion(same?.motion ?? null, { at: now, courseDeg: place.courseDeg, kt: place.kt, wind: deckAir(weather()), deckDeg: deck.landingAreaDeg,
      minWindKt: world.places[ship].facts.landingArea.values.minWindKt, wasSteady: runningWindow(world, ship) !== null });
    known.set(ship, { unit: at.unit, motion, isLost: false, at: place, escorts: lookAtEscorts(ship, same?.escorts ?? new Map(), her, place, tracks) });
    return { ship, frame: frameOf(place, deck), deck, her, headingDeg: at.headingDeg, at: now };
  }

  /** Each due input against the world as the one before left it, each tried once. */
  function tell(ship, now) {
    const tried = new Set();
    for (;;) {
      const world = store.world();
      const due = [...goneInputs(world, ship, presence.isMissing), ...jets.inputsOf(world, ship, now)].find(d => !tried.has(JSON.stringify(d.input)));
      if (!due) return;
      tried.add(JSON.stringify(due.input));
      if (sender.send(due.input)) jets.note(due);
    }
  }

  function tick() {
    const now = wallClock.now();
    if (trackStore.clears !== clears) { clears = trackStore.clears; known.clear(); jets.clear(); }
    const tracks = trackStore.getAll().filter(t => t.simulated !== true);
    presence.note({ clears, ids: tracks.map(t => Number(t.id)), at: now });
    jets.see(directory.shipIds().map(ship => lookAt(ship, tracks, now)).filter(Boolean), tracks);
    for (const ship of directory.shipIds()) tell(ship, now);
    sender.endPass();
  }

  /** A track as the alerts ask about it (measured/minima.js AtShip), or null: no jet of hers. */
  function atShip(trackId) {
    const j = jets.at(trackId);
    const its = j ? aircraftOfUnit(store.world(), j.unit) : null;
    if (!its || its.ship !== j.ship) return null;
    const { leftAt, phase } = j.jet;
    return { ship: j.ship, rangeNm: j.place.rangeNm, phase, isComing: its.facts.recovery.state === 'COMMENCED',
      leftAgoMin: leftAt === null ? null : (wallClock.now() - leftAt) / 60_000 };
  }

  /** The aircraft at her as they are measured (ship/measured/jet.js, frame.js). */
  const jetsOf = (ship) => jets.all().filter(j => j.ship === ship).map(({ unit, type, jet, place, courseDeg, h }) => ({ unit, type, phase: jet.phase, hasLanded: jet.hasLanded, place, courseDeg, h }));
  const escortsOf = (ship) => [...(known.get(ship)?.escorts.values() ?? [])];
  /** The final bearing as she sails now, magnetic; null while she is not on the wind. */
  function measuredFinalOf(ship) {
    const k = known.get(ship);
    if (!k?.at || !['STEADYING', 'STEADY'].includes(k.motion.state)) return null;
    return toMagnetic(k.at.headingDeg - directory.deckOf(ship).landingAreaDeg, k.at.lat, k.at.lon);
  }
  const positionOf = (ship) => {
    const at = known.get(ship)?.at;
    return at ? { lat: at.lat, lon: at.lon, headingDeg: at.headingDeg, courseDeg: at.courseDeg, kt: at.kt, sampledAt: at.sampledAt } : null;
  };
  return {
    tick, escortsOf, jetsOf, positionOf, isMissing: presence.isMissing, coastNmAt: createCoast(terrainStore),
    minimaFor: (a, b) => minimaOf(atShip(a.id), atShip(b.id)), isLowAtShip: (trackId) => isLowAllowed(atShip(trackId)),
    motionOf(ship) {
      const k = known.get(ship);
      if (k?.isLost) return LOST;
      return k?.at && k.motion.state !== null ? { state: k.motion.state, since: k.motion.since, isWindAlarm: k.motion.isWindAlarm, over: k.motion.over } : null;
    },
    finalBearingOf(ship) {
      const [sailed, coming, at] = [measuredFinalOf(ship), comingFinal(ship), known.get(ship)?.at ?? null];
      return coming && at && (sailed === null || !coming.isOnIt) ? toMagnetic(coming.finalDeg, at.lat, at.lon) : sailed;
    },
    /** Her DCS unit name, or null while she is not seen. */
    unitNameOf: (ship) => (known.get(ship)?.at ? trackStore.get(known.get(ship).unit)?.name ?? null : null),
    /** DCS has told of her in the last seconds. */
    isFresh: (ship) => { const age = trackStore.ageMs(known.get(ship)?.unit); return age !== null && age <= FRESH_MS; },
    formationOf: (ship) => formationOf(escortsOf(ship).map(e => e.state)),
    observationOf(ship) {
      const at = positionOf(ship);
      return at ? observationAt({ lat: at.lat, lon: at.lon, elevM: directory.deckOf(ship).shape.restM }) : null;
    },
  };
}

module.exports = { createShips };
