'use strict';

// Where a ship's escorts are ordered to be (state page machine F; design §5, §8a). Pure. `steering` is her facility file's
// (facility/schema-ship-steering.js), null for a ship nobody steers. Stations are [bearing right of the course for flying, NM].
//   formationsOf(world, ship, steering)     { name: stations }: the file's, then those BRIDGE has saved
//   orderedStations(world, ship, steering)  { name, stations, guard }: by escort, the guard's own station still in it
//   placesOf(world, ship, steering)         { escort: Station } as ship/stations.js takes them: the guard is at the plane guard's place
//   stationProblem(stations, guard)         why nobody can be sent there, or null: too near the carrier, too far, too near another.
//                                           The guard is not at its station, so nobody is too near it

const { LIMITS } = require('./limits.js');

const NAME = /^[A-Z0-9][A-Z0-9_-]{0,11}$/;
const { min, max, apartNm } = LIMITS.stationNm;

const bearingOk = (deg) => Number.isFinite(deg) && deg >= 0 && deg <= 360;
const isStation = (s) => Array.isArray(s) && s.length === 2 && bearingOk(s[0]) && s[1] >= min && s[1] <= max;
const xy = ([deg, nm]) => [nm * Math.sin(deg * Math.PI / 180), nm * Math.cos(deg * Math.PI / 180)];

function apart(a, b) {
  const [[ax, ay], [bx, by]] = [xy(a), xy(b)];
  return Math.hypot(ax - bx, ay - by);
}

function stationProblem(stations, guard = null) {
  const all = Object.entries(stations);
  const odd = all.find(([, s]) => !isStation(s));
  if (odd) return `${odd[0]}: a station is a bearing and ${min} to ${max} NM`;
  const there = all.filter(([id]) => id !== guard);
  for (const [i, [a, at]] of there.entries()) {
    const near = there.slice(i + 1).find(([, s]) => apart(at, s) < apartNm - 1e-9);
    if (near) return `${a} and ${near[0]} are less than ${apartNm} NM apart`;
  }
  return null;
}

const factsOf = (world, ship) => world.places[ship].facts;
const formationsOf = (world, ship, steering) => ({ ...factsOf(world, ship).ownFormations.values.saved, ...(steering?.formations ?? {}) });

function orderedStations(world, ship, steering) {
  const { formation, stations, guard } = factsOf(world, ship).shipOrder.values;
  const [[usual, usualStations]] = Object.entries(steering.formations);
  const wanted = stations ?? usualStations;
  const known = (id) => Object.hasOwn(steering.escorts, id); // the file may have changed since it was ordered
  return { name: stations === null ? usual : formation, guard: guard !== null && known(guard) ? guard : null,
    stations: Object.fromEntries(Object.entries(wanted).filter(([id]) => known(id))) };
}

function placesOf(world, ship, steering) {
  const { stations, guard } = orderedStations(world, ship, steering);
  const { planeGuard } = steering;
  return Object.fromEntries(Object.keys(steering.escorts).filter(id => id === guard || stations[id]).map((id) => {
    const [bearingDeg, nm] = id === guard ? planeGuard : stations[id];
    return [id, { bearingDeg, nm, from: id === guard ? 'HEADING' : 'AXIS' }];
  }));
}

module.exports = { NAME, bearingOk, stationProblem, formationsOf, orderedStations, placesOf };
