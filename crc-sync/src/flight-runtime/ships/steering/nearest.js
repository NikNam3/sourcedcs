'use strict';

// Which escort takes which station when a mission begins: the mission puts them where it likes, so each is given the one that makes all their ways
// together the shortest (local). Pure.
//   nearestStations(escorts, places, stations) -> { id: station }   escorts { id: { lat, lon } }, places { id: { lat, lon } } where each station is now,
//                                               stations { id: [bearing, NM] } as ordered; the same ids in all three

const { distanceM } = require('../../nav.js');

function nearestStations(escorts, places, stations) {
  const ids = Object.keys(stations).sort(), far = ids.map(id => ids.map(to => distanceM(escorts[id], places[to])));
  // best[taken] = the shortest ways of the first escorts over the stations in the bit set `taken`
  const best = Array(1 << ids.length).fill(null);
  best[0] = { m: 0, to: [] };
  for (let taken = 0; taken < best.length; taken += 1) {
    const had = best[taken];
    if (!had || had.to.length === ids.length) continue;
    far[had.to.length].forEach((m, i) => {
      const next = taken | (1 << i);
      if (next !== taken && (!best[next] || had.m + m < best[next].m)) best[next] = { m: had.m + m, to: [...had.to, i] };
    });
  }
  return Object.fromEntries(best.at(-1).to.map((station, i) => [ids[i], [...stations[ids[station]]]]));
}

module.exports = { nearestStations };
