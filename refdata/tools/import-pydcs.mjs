// One-shot, human-run import of a DCS map's airfield list from pydcs, kept for the next map:
//   node tools/import-pydcs.mjs <pydcsTerrainDir> <TheaterName>   (e.g. `syria Syria`)
// Prints an airfields/<TheaterName>.json skeleton to stdout: every pydcs Airport with its DCS id and exact DCS
// name, no ICAO. The ICAO codes are filled in by hand from a cited source (docs/wip/SSOT-refdata-resolutions.md).
import { pathToFileURL } from 'node:url';

export const PYDCS_COMMIT = 'c6e16c862faf8063daff190a2495f3d3f60ad11e';

export function airportsUrl(dir) {
  return `https://raw.githubusercontent.com/pydcs/dcs/${PYDCS_COMMIT}/dcs/terrain/${dir}/airports.py`;
}

// Each `class X(Airport):` block's `id = N` and `name = "..."`, in file order.
export function parseAirports(source) {
  const blocks = source.split(/^class (\w+)\(Airport\):$/m).slice(1);
  const airports = [];
  for (let i = 0; i < blocks.length; i += 2) {
    const [cls, body] = [blocks[i], blocks[i + 1]];
    const id = body.match(/^ {4}id = (\d+)$/m);
    const name = body.match(/^ {4}name = "([^"\\]*)"$/m);
    if (!id) throw new Error(`${cls}: no id`);
    if (!name) throw new Error(`${cls}: no name`);
    airports.push({ dcsId: Number(id[1]), dcsName: name[1] });
  }
  return airports;
}

async function main([dir, theater]) {
  if (!dir || !theater) throw new Error('usage: node tools/import-pydcs.mjs <pydcsTerrainDir> <TheaterName>');
  const url = airportsUrl(dir);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  const airfields = parseAirports(await res.text()).map((a) => ({
    ...a, aliases: [], icao: null, icaoKind: 'NONE', source: `pydcs ${PYDCS_COMMIT.slice(0, 7)}`,
  }));
  if (airfields.length === 0) throw new Error(`${url}: no Airport classes`);
  const file = {
    schemaVersion: 1,
    _comment: `Airfields of ${theater}: dcsId and dcsName from pydcs dcs/terrain/${dir}/airports.py @ ${PYDCS_COMMIT}.`,
    theater,
    airfields,
  };
  process.stdout.write(`${JSON.stringify(file, null, 2)}\n`);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((err) => {
    process.stderr.write(`${err.message}\n`);
    process.exit(1);
  });
}
