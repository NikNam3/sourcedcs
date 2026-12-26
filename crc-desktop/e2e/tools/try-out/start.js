'use strict';

/* npm run try-out -- [NAME]: a controller window on a server of its own with flying aircraft, no DCS and no login.
 *
 * The first run starts everything (the SOT, crc-sync, a fake DCS and SRS, three filed departures at Incirlik, two arrivals
 * from a Center that is played, one airspace hot and one booked) and opens a window; Ctrl-C or closing that window ends it all. A further run with another
 * NAME opens one more controller's window on the same server. `--no-window` starts the servers alone. The charts are invented;
 * `--center` leaves the Center (LTAA15L) to you: nobody plays it, and the arrivals come without a flight record. `--data=<directory>` takes published ones instead (published.js).
 */

const servers = require('./servers');

process.env.E2E_LANE = String(servers.LANE); // helpers/sot.js's

const { openWindow } = require('./window');

async function startAll({ data, playsCenter }) {
  const { startFakeDcs, fakeDcsPort } = require('../../helpers/fake-dcs');
  const { seedSot, seedSotAsAdmin, bookAirspace } = require('../../helpers/sot');
  const { putCharts } = require('../../helpers/charts');
  const { importPublished } = require('./published');
  const { startFakeSrs } = require('./fake-srs');
  const { startTraffic, planOf, DEPARTURES, ARRIVALS, BOOKINGS, FIXES } = require('./traffic');
  const { startCenter } = require('./center');

  const navPoints = Object.entries(FIXES).map(([name, p]) => ({ name, ...p }));
  const dcs = await startFakeDcs(fakeDcsPort(servers.SYNC_PORT), { units: true, navPoints });
  const srs = startFakeSrs(servers.SRS_PORT);
  const { stateDir, stop } = await servers.startServers();
  const end = () => { stop(); process.exit(0); };
  for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, end);

  if (data) importPublished(data, servers.SYNC_PORT); else await putCharts(seedSotAsAdmin);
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
  const end = running ? () => process.exit(0) : await startAll({ data, playsCenter: !args.includes('--center') });
  console.log(`try-out: ${running ? 'joined' : 'started'}, ${servers.urls.app}`);
  if (!args.includes('--no-window')) (await openWindow(servers.urls.app, name)).on('close', end);
}

main().catch(e => { console.error(e.message); process.exit(1); });
