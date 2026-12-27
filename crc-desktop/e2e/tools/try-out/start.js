'use strict';

/* npm run try-out -- [NAME]: a controller window on a server of its own with flying aircraft, no DCS and no login.
 *
 * The first run starts everything (the SOT, crc-sync, a fake DCS and SRS, three filed departures at Incirlik, two arrivals
 * from a Center that is played, one airspace hot and one booked) and opens a window; Ctrl-C or closing that window ends it all. A further run with another
 * NAME opens one more controller's window on the same server. `--no-window` starts the servers alone. The charts are invented;
 * `--center` leaves the Center (LTAA15L) to you: nobody plays it, and the arrivals come without a flight record. `--ship`
 * adds the carrier with her escorts and four jets, and steers her by the plan of her air plan. `--data=<directory>` takes published ones instead (published.js).
 */

const servers = require('./servers');

process.env.E2E_LANE = String(servers.LANE); // helpers/sot.js's

const { openWindow } = require('./window');

/** The mission's weather with the carrier: a wind to launch into. */
const WIND = { wind: { atGround: { speed: 6, dir: 60 }, at2000: { speed: 8, dir: 70 }, at8000: { speed: 15, dir: 80 } }, groundTurbulence: 0, season: { temperature: 22 }, qnh: 760,
  visibility: { distance: 80000 }, enable_fog: false, fog: { thickness: 0, visibility: 0 }, enable_dust: false, dust_density: 0, clouds: { base: 700, thickness: 300, density: 3, iprecptns: 0 }, name: 'TRY-OUT' };

async function startAll({ data, playsCenter, ship }) {
  const { startFakeDcs, fakeDcsPort } = require('../../helpers/fake-dcs');
  const { seedSot, seedSotAsAdmin, bookAirspace } = require('../../helpers/sot');
  const { putCharts } = require('../../helpers/charts');
  const { putCarrierRecords, startCarrier } = require('../../helpers/carrier');
  const { importPublished } = require('./published');
  const { startFakeSrs } = require('./fake-srs');
  const { startTraffic, planOf, DEPARTURES, ARRIVALS, BOOKINGS, FIXES } = require('./traffic');
  const { startCenter } = require('./center');

  const navPoints = Object.entries(FIXES).map(([name, p]) => ({ name, ...p }));
  const dcs = await startFakeDcs(fakeDcsPort(servers.SYNC_PORT), { units: true, ships: ship, navPoints, weather: ship ? WIND : null });
  const srs = startFakeSrs(servers.SRS_PORT);
  const { stateDir, stop } = await servers.startServers({ ship });
  const end = () => { stop(); process.exit(0); };
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, end);
  process.on('exit', stop); // also when what follows fails

  if (data) importPublished(data, servers.SYNC_PORT); else await putCharts(seedSotAsAdmin);
  if (ship) { await putCarrierRecords(seedSot, seedSotAsAdmin); await startCarrier(dcs); }
  const traffic = startTraffic({ dcs, srs, stateDir });
  for (const d of DEPARTURES) {
    traffic.add(d);
    await seedSot('flight-plans', 'dd1801', { op: 'file', plan: planOf(d) });
  }
  for (const [airspaceId, slot] of BOOKINGS) await bookAirspace(airspaceId, slot);
  const center = playsCenter ? await startCenter(servers.urls.sync) : null;
  for (const a of ARRIVALS) {
    setTimeout(() => {
      const { lat, lon, altFt, hdg } = a;
      traffic.add(a, { lat, lon, altFt, hdg, kt: 420 });
      center?.sendIn(a).catch(e => console.error(e.message));
    }, a.afterMin * 60000);
  }
  return end;
}

async function main() {
  const args = process.argv.slice(2);
  const name = args.find(a => !a.startsWith('-')) ?? 'CONTROLLER';
  const data = args.find(a => a.startsWith('--data='))?.slice('--data='.length);
  const running = await servers.up(servers.urls.sync);
  const end = running ? () => process.exit(0) : await startAll({ data, playsCenter: !args.includes('--center'), ship: args.includes('--ship') });
  console.log(`try-out: ${running ? 'joined' : 'started'}, ${servers.urls.app}`);
  if (!args.includes('--no-window')) (await openWindow(servers.urls.app, name)).on('close', end);
}

main().catch(e => { console.error(e.message); process.exit(1); });
