'use strict';
// Human-run (docs/wip/DES-NIXOS.md §12): makes one RIPE Atlas ping measurement of sourcedcs.page with the human's
// Atlas key and prints its id, which goes into targets.json's "atlas" list. 10 probes worldwide every 5 minutes, about
// 8,600 credits a day. Atlas resolves the name on each probe, so the measurement follows the move to a new address.
//
//   ATLAS_API_KEY=... node infra/uptime/atlas-create.js --af 4     (IPv4; --af 6 once sourcedcs.page has AAAA)
const TARGET = 'sourcedcs.page';

function request(af) {
  if (af !== 4 && af !== 6) throw new Error('--af must be 4 or 6');
  return {
    definitions: [{
      type: 'ping',
      af,
      target: TARGET,
      description: `sdcs-prod ping IPv${af} (DES-NIXOS §12)`,
      interval: 300,
      packets: 3,
      resolve_on_probe: true,
    }],
    probes: [{ requested: 10, type: 'area', value: 'WW' }],
    is_oneoff: false,
  };
}

async function main(argv) {
  const at = argv.indexOf('--af');
  const af = Number(at >= 0 ? argv[at + 1] : NaN);
  const key = process.env.ATLAS_API_KEY;
  if (!key) throw new Error('set ATLAS_API_KEY (an Atlas API key allowed to create measurements)');
  const res = await fetch('https://atlas.ripe.net/api/v2/measurements/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Key ${key}` },
    body: JSON.stringify(request(af)),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Atlas answered ${res.status}: ${JSON.stringify(body.error || body)}`);
  console.log(`measurement ${body.measurements.join(', ')}: add it to infra/uptime/targets.json "atlas"`);
}

if (require.main === module) {
  main(process.argv.slice(2)).catch((e) => {
    console.error(`atlas-create: ${e.message}`);
    process.exit(1);
  });
}

module.exports = { request };
