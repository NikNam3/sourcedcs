# The openAIP import: the Centers' airspace

Written 2026-12-18; **built the same day on `sm-s3`** (ADR 0185). §3's table is the first plan's: the outlines are now
built by `tools/fir_outlines/` (§7a), and §4 to §6 are as built (H310). No data moves before the human's OK (2026-12-18).
Rulings so far: H299 (order: after airspace, before the alerts; v2.6.0 waits for it), H284 (the Center takes an empty
approach's airspace), the pitch answers of 2026-12-18 (A1 Center airspace only, my call on the cost the human left to me;
B1 Syria first; C1 every FIR on the map, a Facility per ACC, one Position each to start; the licence is fine).

## 1. Goal

Replace the hand-drawn `SYRIA-CENTER` with the real Center airspace of every FIR on the Syria map, so that a point's
owner is a real ACC, outside every area is Class G and nobody's, and a handoff between Facilities has a real receiver.

**Non-goals:** control zones and terminal areas (A1: every non-G area needs an owner Position, so each would need a
Facility; one comes with its field's Facility, Konya first); restricted, prohibited and danger areas; MOAs and training
areas (hand-made, H170); other theaters (the same tool later); real sectors (one Position per ACC; a split is a hand edit).

**Anti-goals:** an openAIP call outside the one fetch tool; a second fetch of the same data; a hand edit undone by an
import; a hand-made record touched by it; the raw data in git.

## 2. What is fetched, and what it costs

openAIP's API (`api.core.openaip.net/api/airspaces`, key in the header `x-openaip-api-key`, from `OPENAIP_API_KEY` in
the repo's git-ignored `.env`) filters by `country` and `type`; it has no rectangle filter. Credits are limited and the
API asks for caching, so:

- **One request per country**, types 10 FIR, 11 UIR, 26 CTA, 27 ACC sector, 33 FIS sector, 34 LTA, 35 UTA, `limit=1000`,
  `fields` only what §3 reads. The Syria map's countries: TR, CY, LB, SY, IL, JO, IQ (7 requests, sent
  2026-12-18), then EG and GR for the Cairo and Athens FIRs in its south-west corner (`--countries EG,GR`, 2 more).
- The tool first prints the requests it would make and stops; it sends them only with `--go`, never more than
  `--max-requests` (no default: the human gives it).
- The answer is written once to `/home/nklx/dev/personal/openaip-cache/<theater>-<date>.json`, outside git (CC BY-NC:
  using it is fine, publishing the raw file in a public repo is not needed). Everything after reads that file. A later
  fetch asks only for what changed (`updatedAfter`, the last file's date).
- Tests read small pieces cut from it into `sot/tests/fixtures/openaip/`, a few areas, with the attribution line.

## 3. From openAIP to our records

| openAIP | ours |
|---|---|
| type 10, 11, 26, 27, 33, 34, 35 | a `JURISDICTION` |
| `icaoClass` 0–6 | class A–G; 8 (unclassified) none, then `vfrService` is needed: a fault the report names |
| limit unit 6 FL, datum STD | `{ value, unit: 'FL' }` |
| unit 1 ft, datum MSL / GND | `MSL` / `AGL`, the value as it is |
| unit 0 m | feet, rounded to 100 ft, a note in the report (the SOT has no metre unit) |
| `geometry` Polygon | `POLYGON`; over 200 points simplified (Douglas-Peucker, 100 m to start), the largest shift reported |
| `_id` | `origin: { from: 'OPENAIP', id }` |
| `name`, `remarks` | `name`, `sourceText` |

- **Which areas of a FIR**, as jurisdiction areas may not overlap (`shared-volume.ts`): ACC sectors where openAIP has
  them; else the control areas (CTA, LTA, UTA); else the FIR and UIR themselves. One stack per FIR, never two sets. What is
  left out, and why, is in the report.
- **Owner:** the ACC's Position, from one small table in the tool (country or FIR to Position, §5), shown in the report.
  A Class G area has none and stays nobody's.
- **Codes:** `<FIR>-<kind>[-n]` (`LTAA-CTA-1`), proposed by the tool and reviewed in the dry run, as the board import's
  `codes.ts` does; a code once given stays with its openAIP id.
- **Our own areas inside a Center:** Ankara's areas exclude `LTAG-RAPCON` and `LTAG-CZ`; this is a hand edit, so it
  is in `handSet` and survives. `excludes` holds at most 16; more fields come with their Facilities, one at a time.
- **Only map-touching areas:** an area wholly outside the Syria map (`terrainExtent`, through the theater's `tm`) is
  left out and listed.

## 4. The SOT side (as built, H310)

- **No new op.** `sot/tools/import-outlines.ts` puts the outlines file's records with the domain's own `put` (`expect:
  'absent'`), an area after the ones it excludes, as app admin; they are hand records (`origin` HAND), their
  `sourceText` naming openAIP, the AIP or Natural Earth. The outlines are cut and simplified as one, so a later openAIP
  fetch is a rebuild and a compare, never a field-by-field merge: `origin` OPENAIP and `handSet` stay unwritten.
- **Without `--go` it sends nothing:** it runs the SOT's own record checks and the no-overlap rule (`shared-volume.ts`)
  in-process over the file and the stored areas, and lists the deletes and puts. A record the SOT would refuse, a code
  already stored (without `--resume`, or stored differently with it), an exclude that names no area, or shared volume
  stops it before anything is sent (exit 2).
- **`--replace <code>`** deletes the hand-drawn Center first (production: `ANKARA-FIR`, the airspace move's code for
  `SYRIA-CENTER`): the SOT refuses every new area while it stands. The Center has no air for the seconds the puts take,
  so it runs outside a mission.
- Shared with the Board's import (`import-airspaces.ts`): `tools/airspaces/sending.ts` (stored rows, the send order,
  stored-equals-file); the tests share `tests/helpers/tool-sot.ts`.
- Rehearsed 2026-12-18 on a local SOT: the reference import, the airspace move from the human's copy of production's
  Board, then the outlines (17 put, `ANKARA-FIR` deleted).

## 5. The crc-sync side (as built)

- **A Facility per ACC on the map**, one Position each, role `CTR`, its `frequencyOwners` the FIR code and its service
  `<FIR>/CTR`: Ankara (`CTR`, Facility `CENTER` renamed `ANKARA`: production's state names `CENTER` only in the old
  Board, which v2.6.0's split does not carry), Istanbul `IST`, Nicosia `NIC`, Ercan `ERC`, Athens `ATH`, Damascus
  `DAM`, Beirut `BEY`, Tel Aviv `TLV`, Amman `AMM`, Baghdad `BAG`. Ankara keeps `planFields: ["*"]`.
- **No topology in the files:** a handoff between Facilities goes to the owner of the next airspace along the course
  (`flight/receivers.js`, S2); each file has its own `outbound` and `inbound` halves only. **No consolidation across
  Facilities** (Q18): one controller works several Centers by holding several Positions.
- **H284** (`flight-runtime/approach-cover.js`): an approach (role AP) nobody holds is covered by the owners of the areas
  that cut its area out in another Facility (the airspace reader's `ownersAround`). While covered, the lookups add the
  approach's transfers to and from the Center on the same terms, give the Center its release (`releaseOwner`) and
  count its airspace as the Center's (`inAirspace`). Never the tower's, Ground's or Delivery's work.
- **Nothing new reads openAIP:** crc-sync reads the SOT's areas as before.

## 6. Attribution (as built)

"Airspace data © openAIP", linking https://www.openaip.net, in the footers of the website's airspace pages
(`airspace-admin.html`, `bookings.html`), and "Airspace © openAIP" in CRC's map credits (the airspace source's
attribution). CRC opens no external link but the update's download page, so there it is text, like the MapTiler credit.

## 7. Order and gates

1. Fetch: 9 requests, sent 2026-12-18 on the human's go (TR CY LB SY IL JO IQ, then EG GR).
2. The outlines and the review map: the human's OK 2026-12-18 (H308, H309).
3. Build (H310): done 2026-12-18; the SOT's, crc-sync's, crc-desktop's and the website's suites green.
4. **Production:** after the v2.6.0 deploy and the airspace move, the human runs the import (`infra/RUNBOOK.md`,
   "The Centers' airspace (openAIP round)"). The frequency records of the new Centers come first or after; until one is
   there a Center's controller sees no frequency of its own.

## 7a. What the fetch found, and the outlines (2026-12-18, H308)

openAIP has Center airspace on the map only for Ankara, Istanbul, Nicosia (FL195-FL660), Ercan and Athens; nothing for
Syria, Lebanon, Israel, Jordan, Iraq or Egypt. So the outlines are **built by hand-run Python** (`tools/fir_outlines/`,
Shapely and pyproj through nix, like perf's extractor): openAIP's outlines where it has them, the other FIRs from their
AIPs (sea lines, corners) and Natural Earth's land borders, each FIR's classes from its AIP (`spec.py` names the source
of each). The map is cut so every point is one FIR's or nobody's, neighbours share the same edge, and the outlines are
simplified together to the SOT's 200 points. Output: `openaip-cache/fir-outlines-<theater>.{json,html}` (records, a
review map), outside git. `sot/tools/openaip/check-outlines.ts` runs the SOT's own record checks and no-overlap rule
over the file, in-process. A FIR typed in from its AIP is a hand record (`origin` HAND); only an openAIP outline carries
`OPENAIP` and its id.

## 8. Module layout

- `tools/fir_outlines/` (Python, run by hand through nix): `spec.py` (each FIR's sources, Position, classes),
  `geo.py` (the plane, the map), `cut.py` (the map into FIRs), `records.py` (simplify, records), `report.py` (the
  review map), `build.py` (the command).
- `sot/tools/openaip/`: `fetch.ts` (requests, cap, cache), `requests.ts` (its pure helpers).
- `sot/tools/import-outlines.ts` (the command), `sot/tools/airspaces/sending.ts` (shared with the Board's import).
- `crc-sync/config/efsp-facility-<name>.json` (data), `crc-sync/src/flight-runtime/approach-cover.js` (H284),
  `crc-sync/src/airspace/areas.js` `ownersAround` (the one reader of the SOT's areas, `one-airspace-system.test.mjs`).

## 9. Does this duplicate anything? (searched, 2026-12-18)

- **`import-airspaces.ts`** sends areas in the excludes order with `--resume`: its ordering, stored rows and
  stored-equals-file moved to `tools/airspaces/sending.ts` and both imports use it. The new command stays separate: the
  old one runs only into an empty item, and production's is not empty.
- **The SOT's rules** (record checks, `shared-volume.ts`) run in the import's dry run as the same code `put` runs; no
  copy. The first offline checker (`check-outlines.ts`) was removed for it.
- **The Facility files** use the discovery of ADR 0172 and the receivers of S2; no new crc-sync code for them.
- **H284** is one module read by `lookups.js`; it asks the airspace reader (`ownersAround`) instead of reading the SOT's
  areas itself.
- **`fetch.ts`** is the only code that calls openAIP.

## 10. Open

- The frequency records `<FIR>/CTR` of the nine new Centers: the real ACC frequencies (human, 2026-12-18), sent in
  production by the runbook's step. Four are read in an official document, three only in search excerpts (their sites
  refused the download), Ercan's is in no AIP and Baghdad's is the weakest; a check against the current AIPs may change
  them (a `put` with `expect` the version).

| Key | MHz | Source |
|---|---|---|
| `OSTT/CTR` | 121.300 | Syria eAIP 2026, ENR 2.1, Damascus ACC main |
| `LLLL/CTR` | 132.050 | Israel eAIP 6 AUG 2026, ENR 2.1, Tel-Aviv East en-route |
| `LTBB/CTR` | 119.575 | AIP Türkiye ENR 2.1, Ankara ACC sector 6 (the map's Istanbul corner), first of five, none marked main |
| `OLBB/CTR` | 119.300 | AIP Lebanon, OLBA, Radar ACC |
| `OJAC/CTR` | 128.500 | AIP Jordan AMDT 14/2016, Amman ACC upper sector (search excerpt) |
| `LCCC/CTR` | 126.305 | AIP Cyprus AMDT 2026, Nicosia ACC East sector, 8.33 kHz name (search excerpt) |
| `LGGG/CTR` | 126.125 | AIP Greece AMDT 2022, Athinai ACC sector LGGGRDSU, Rhodes upper (search excerpt) |
| `ERCAN/CTR` | 126.700 | IFALPA/IFATCA briefing 23ATSBL01 (2023); Ercan is in no ICAO AIP |
| `ORBB/CTR` | 129.100 | no current Iraq AIP online: operator guidance, monitor 129.1 above FL235 (weakest) |

- Athens' classes, and Tel Aviv's and Baghdad's split, are assumed (H309, H308); a check against their AIPs may change
  `spec.py` and a rebuild.
