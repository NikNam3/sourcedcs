# Single source of truth: what the repo actually holds

Status: analysis only, 2026-11-28. No code was changed. This checks the SSOT design brief (identity in Casdoor,
reference data in one git repo behind one read-only API, live state behind owning services, one Postgres) against
the code on `main` at `c0badc33`.

**Legend.** **V** = verified in the code (path:line given, or checked by `cmp`/`diff`/grep). **I** = inferred.
**?** = not determined; what would settle it is named.

---

## 0. The short version

**Status (2026-11-28): phases 0 and 1 are done** (branch `ssot-p01`, `DES-SSOT.md` §8). `refdata/` holds
theaters, airfields per theater, SAM systems, weapons, carrier types and aircraft types; miztoyaml, atobrief, crc-sync
and crc-desktop read it and their copies are deleted (`crc-sync/tests/no-reference-copies.test.mjs` pins it). One
deviation from D7: crc-sync's hull config `config/efsp-carriers.json` stayed crc-sync config, and refdata holds the
DCS carrier types instead.

1. **The brief's premise only partly matches the repo.** No tool fetches airport data from an external API
   (grep across all services finds no airport, navdata, openAIP, METAR or weather URL, **V**). The drift is real,
   but it comes from **hand-typed tables copied between tools**, not from "several similar-but-different APIs".
   The one runtime airport source is DCS itself (`GetAirbases`), and it gives only name, coalition, centre position
   and elevation, with no runways (`crc-sync/protos/dcs/common/v0/common.proto:318-334`, **V**).
2. **The copies already disagree.** miztoyaml's airfield table gives different ICAO codes from `icao.json` for 5
   fields. The UTC offset for Normandy is 0 in one table and 1 in the other. The LTAG tower frequency has three
   different values in three files (section 2).
3. **Four parts of the brief change** (section 4):
   - **The database is a standalone Postgres** (decision C), separate from the MariaDB that Casdoor and the wiki
     use. Section 4.1 has the MariaDB-vs-Postgres comparison. No working store moves into it for tidiness.
   - **Airspace and frequencies are not plain reference data.** They have a shipped default layer and a live layer
     that controllers edit, and crc-sync already owns the live layer (ADR 0098, 0131, 0138).
   - **Sim time is not stored anywhere** (decision A). In-game Z comes from DCS through crc-sync's mission clock;
     in-game L is Z plus the theater's UTC offset, a refdata fact. The in-game-vs-real difference is never saved.
     The sim state service therefore owns no time at all.
   - **Sim weather splits into an intent and an actual.** The generated weather and forecast can live in a sim
     state service. What DCS actually simulates must stay read from DCS, or ATIS will disagree with the cockpit.
4. **The read-only reference API can be static files.** A schema-checked `refdata/` folder in this monorepo would be
   served by nginx exactly like perf, and vendored into images at build time. crc-sync must start with no network
   dependency, so it cannot fetch at boot.
5. **Lowest-risk first moves** cost almost nothing: delete two dead client tables, fix miztoyaml's wrong ICAO
   codes, and add a parity test for the Normandy offset (section 5, steps 0-2).

### Decisions taken (2026-11-28)

- **A. Time.** The offset between in-game Z and real Z is never stored. Only in-game Z and L are available, and
  they come from crc-sync (section 4.3).
- **B. Scope.** The brief's DCS mission script, weather generator, "ATC tools" and "tracking tools" are a draft,
  not existing tools. This work is limited to giving **this monorepo** a single source of truth.
- **C. Database.** A standalone database instance. Postgres, after checking MariaDB (section 4.1).
- **D. Disagreeing copies.** Resolved by checking pydcs, MOOSE and the AIP. Each resolution is written down with its
  source for the human to review (section 2.1).

---

## 1. Inventory

### 1.1 Databases and volumes (infra)

| Store | Holds | Writer | Readers | Evidence |
|---|---|---|---|---|
| MariaDB `casdoor` | users, roles, OAuth apps | Casdoor | Casdoor only | `infra/init.sh:3-9`, `infra/casdoor_entrypoint.sh:9-10` **V** |
| MariaDB `wiki` | MediaWiki | MediaWiki, CasdoorSync extension (user and role mirror, daily full sync) | MediaWiki | `init.sh`, `infra/mediawiki/extensions/CasdoorSync`, compose `:109-138` **V**. DB name wiring **?** (`LocalSettings.php` is gitignored; read it on prod) |
| `sourcedcs-web-data` volume | about 17 JSON files plus `releases/` | sourcedcs-web | sourcedcs-web; crc-sync over HTTP | `sourcedcs-web/store.js:17-37` **V** |
| `crc-sync-state` volume | Board, mutation log, frequencies, ATIS config, mission session, collab overlay, terrain cache | crc-sync | crc-sync; clients over `/feed` | `crc-sync/src/state-paths.js:49-93` **V** |
| `mariadb-data`, `mediawiki-images`, certbot, `casdoor-conf` | as named | — | — | compose `:296-303` **V** |

No other service touches MariaDB: main-website, atobrief, crc-sync and perf are on the `web` network only (compose
`:192,:213,:226,:286`, **V**). **There is no Postgres, SQLite, Mongo or Redis anywhere (V).**

### 1.2 crc-sync

**Shipped in the image, hand-edited, never written by code**
- `config/theaters.json`: per theater, UTC offset, transition altitude, TM central meridian, optional magvar
  override, terrain extent. Read at `src/theaters.js:57` with a field-by-field `state/` overlay. **V**
- `config/efsp-facility-{incirlik,center,tactical,carrier}.json`: Positions, position frequencies, radars, bays,
  the SFA pool, runway status (LTAG 05/23, `endHeadingsTrue` 52.7/232.7), PAR thresholds and course. **V**
- `config/efsp-airspaces.json`: standing airspace (LTAG-CZ, LTAG-RAPCON, CVN-72-CCA), hand-entered from AIP
  Türkiye. It is seeded into the Board once (ADR 0125). **V**
- `config/efsp-stereo-routes.json`, `efsp-carriers.json` (CVN-72 / UNION), `sensor-specs.json` (radars by DCS
  type), `par.json`, `alerting.json`, `comm-card.json`, and tuning files. **V**
- `data/icao.json`: 105 entries mapping DCS airfield display name to ICAO. Hand-typed, no source cited. **V**
- `data/wmm/WMM2025.COF`: NOAA coefficients, verbatim. **V**
- `data/terrain/Syria-500m.terrain.gz`: built from DCS `land.getHeight` (ADR 0133). **V**

**`state/` (written by code)**
- `efsp-board.json`: Strips, flight data, codes, airspace registry, runway statuses, carriers. **V**
- `efsp-mutations.jsonl`: the audit log. **V**
- `efsp-frequencies.json`: runtime frequency overrides set by controllers. **V**
- `apt-config.json`: per-airport ATIS frequency, runway, info letter, and **manual visibility and clouds**. **V**
- Also: `mission-session.json`, `collab-overlay.json`, the terrain cache, and metrics and traffic count. **V**

**Upstreams** (`src/grpc-client.js`, **V**)
- DCS-gRPC:
  - `StreamUnits`; `GetScenarioCurrentTime`, polled every 5 s and the source of the mission clock.
  - `GetTheatre`; `GetAirbases` (name, coalition, position, elevation; ICAO looked up in `icao.json`).
  - `GetBullseye`; per-airport `GetWind` plus `GetTemperatureAndPressure` every 60 s.
  - `CustomService.Eval` for nav points, drawings, datalink and terrain.
- SRS (transponders, and the radio relay).
- Casdoor (token exchange).
- sourcedcs-web: `/api/fpl1801/*` and `/api/bookings/service/upcoming`.
- **No internet weather or navdata API.** It reads no DCS cloud preset or visibility either.

**Served** (`src/app/http-routes.js`, **V**)
- `/api/apt-weather`, `/api/magnetic/to-true`, `/api/terrain/grid`, `/api/stereo-routes`, `/api/flight-plan-*`,
  `/api/client-config` (MapTiler key).
- `/api/airspace-registry*`, token-gated, consumed by sourcedcs-web. nginx 404s it publicly
  (`default.conf.template:134`).

### 1.3 crc-desktop and lxsrs_v2

- **Bundled data, served at `/data/*`** (`app/server.js:159-168`):
  - `aircraft-types.json`: 51 DCS types mapped to labels. Used by `track-label.js:136`. **V**
  - `airports.json`: 87 ICAO entries with `names[]` and `hasApproach`. **Loaded at `app.js:72,79` into `airportsDb`
    and never read again (V, grep).** It is dead.
  - `icao.json`: **byte-identical to `crc-sync/data/icao.json` (V, `cmp`) and read by no client code.** It is dead.
- **`config.json`** (tracked): crc-sync URL, Casdoor client, SRS host and port, radio frequencies. **V**
- **localStorage** `crc-desktop-settings`:
  - The `apt-config` frame handler copies the server's squadron-wide ATIS config into it (`app.js:376-398`).
  - `transitionAltFt` is copied in from the `theater` frame (`app.js:361`). **V**
  - So server-owned data is persisted on the client.
- **Hardcoded copies of server values with no parity test**:
  - The transition-altitude fallback 18000 appears in about 10 places (`airspace-layer.js:27,131`,
    `panels/efsp/airspace-draft.js` ×6, `airspace-rules.js:108`).
  - PAR defaults: glidepath 3.06 and azimuth 15 (`par-model.js:22,29`).
  - Unused radar heights (`app.js:55-56`).
  - **V**
- **ATIS text and METAR-style phrasing are composed on the client** (`panels/aprt-panel.js:516-604`). crc-sync only
  speaks the text it is sent (`atis-transmit.js:61-63`). **V**
- **External calls**: MapTiler, OpenFreeMap, unpkg and jsdelivr CDNs, the Casdoor popup, and the updater against
  `sourcedcs.page/downloads`. No weather or navdata. **V**
- `crc-desktop/python-pkg/lxsrs_v2` is identical to `lxsrs_v2/` (`diff -rq`), guarded by
  `scripts/check-lxsrs-sync.sh`. **V**

### 1.4 sourcedcs-web (the main page and the Discord bot)

- **Discord-keyed** (by Discord user id): `members.json` (roster cache plus admin overrides and vacations),
  `voice-activity.json`, `activity-scores.json`. **V**
- **Casdoor-keyed** (by `sub`): `pilot-registry.json` (copies sub, name and callsign from the JWT),
  `skill-grades.json`, `grading-requests.json`, `flight-plans.json` (DD175), `fpl1801.json` (DD1801/ICAO),
  `bookings.json`. **V**
- **Other files**: `events.json` (local events plus copies of Discord scheduled events), `applications.json`,
  `squadrons.json`, `discord-roles.json` (keyed by **role name**), `booking-resources.json` (legacy ranges and
  controller positions, **each with a frequency typed by hand**), `skill-tree.json` (seeded from `data-seed/`), and
  gallery and releases. **V**
- **The Discord bot**:
  - Reads guild roles and members, scheduled events, and voice state over the gateway.
  - Posts applications, grading requests, flight plans and bookings.
  - It posts no weather and no time, and never changes Discord roles. **V**
- **Served to other tools**:
  - `/api/fpl1801/by-callsign/:cs` (no auth) and `/api/fpl1801/service/all` (token), both read by crc-sync.
  - `/api/bookings/service/upcoming` (token), read by crc-sync.
  - Releases, read by CI and the updater.
  - **V**
- **Airspace**: none is stored here. It is read and written through crc-sync's registry (`crcsync-client.js:3-6`,
  ADR 0098). **V**
- **The "tracking tool" in the brief is part of sourcedcs-web**: grades, grading requests, voice activity and
  activity scores. There is no separate tool. **V**

### 1.5 atobrief

- **Rooms and packages are memory only** (`server.js:178-191`). The package YAML lives on the user's disk, loaded
  by FileReader and saved by download. **V** So the ATO has no server-side owner today.
- **Every package carries its own reference data inline** in `registry:`:
  - airfields (ICAO, coords, `elevation_ft`, runways), carriers, tankers (TACAN), control agencies and frequencies
    (`docs/atobrief/yaml-format.md:61-408`).
  - Weather is raw METAR/TAF text (`:1049-1193`). **V**
- **Own tables**:
  - `data/sam_database.json`: 9 SAM types.
  - `public/js/loadout.js` `WEAPON_DB`: short loadout codes. It holds no CLSIDs; CLAUDE.md is wrong on that point.
  - `geo-data.js` `CITIES`: 43 entries.
  - `editor/spins-presets.json`.
  - **V**
- **External calls**: Natural Earth GeoJSON (CloudFront), and OSM, OpenTopoMap and ArcGIS tiles. **V**
- **USMTF export**: `/api/rooms/:id/ato.usmtf`, `POST /api/usmtf`. Nothing in the repo calls them. **V**

### 1.6 tools, perf, root data

- **tools/miztoyaml**:
  - `projection.py:13-25`: TM constants for 11 theaters (lon0, fe, fn, k0) from pydcs. **V**
  - `build_doc.py:388-397`: UTC offsets for 8 theaters. **V**
  - `build_missions.py:14-46` `AIRDROME_IDS`: DCS airdrome id mapped to ICAO, about 30 entries. **V**
  - `sam.py:20-83`: SAM systems. **V**
  - `weapons.py`: reads `data/weaponsdata.json` (1265 CLSIDs) and keeps a `_WEAPON_CAT` table that must be kept in
    step with `loadout.js` by hand. **V**
  - It emits a synthetic `METAR XXXX` from the .miz weather block (`parse_flights.py:333-385`). **V**
  - It does **not** emit airfield elevation or runways (grep). **V**
- **perf**: no airfield data today. **Step 3 plans airfield profiles** (runway ends, heading, length, threshold
  elevations, surface) as one JSON file in `perf/src/airfields/`, and says *"the later SOURCE data consolidation
  replaces only that package"* (`docs/wip/TOLD.md:91,1043,1163`). **V** This is the only place in the repo that
  plans for this consolidation.
- **Root `data/`**: `weaponsdata.json` (read by miztoyaml) and `rosethorn-f16v2.dtc`, a DCS data cartridge that
  nothing reads. **V**
- **`docs/atobrief/default_freq`**: a preset frequency list for LTAG TWR/APP/PAR. Nothing reads it. **V**
- **Not in the repo, though the brief names them**:
  - A DCS mission script. The only `.lua` is a synthetic missile-sim sample; crc-sync uses `CustomService.Eval`
    instead.
  - A weather generator.
  - Any Discord bot outside sourcedcs-web.
  - "ATC tools" other than crc-desktop and crc-sync.
  - **V** for each absence.

---

## 2. Duplicates

Ordered by how much damage the drift can do.

| # | Data | Copies | How they differ |
|---|---|---|---|
| D1 | **Airfield name/id → ICAO** | `crc-sync/data/icao.json` (105, the live one); `crc-desktop/app/data/icao.json` (identical, dead); `crc-desktop/app/data/airports.json` (87, adds `hasApproach`, dead); `tools/miztoyaml/build_missions.py` `AIRDROME_IDS` (~30, keyed by DCS airdrome **id**); every atobrief package `registry.airfields` | **miztoyaml disagrees** (V, compared): Bassel Al-Assad OS78 vs OSLK; Khalkhalah OSLK vs OSHL; Hatay OSHL vs LTDA; Qamishli OSQM vs OSAQ; Batumi UG24 vs UGSB. `"OSHMH"` (Hama) is not a valid 4-letter ICAO. Hama, Marj Ruhayyil, Jirah, Kuweires, Tabqa and Rayak are missing from `icao.json`. **I**: the Persian Gulf (100+) and Caucasus (200+) ids look invented, and one int key across theaters can collide (DCS ids are per theater; check against pydcs) |
| D2 | **LTAG frequencies** | facility file (TWR 251, GND 275.8); `state/efsp-frequencies.json` (prod overrides; local copy TWR 233.95, GND 371.35); `state/apt-config.json` (ATIS 377.475 / 129.750); `docs/atobrief/default_freq` (TWR **360.100**, APP 340.775, PAR 282.500); `booking-resources.json` controller frequencies; each package's `registry.frequencies`/`control_agencies`; the DTC file | **Prod (read 2026-11-28, V)**: TWR 233.95, GND 371.35, plus rows added at run time: RAPCON 362.3, PAR 282.5, CD 372.45, OPS 323.3; CENTER LTFA 380.25; CARRIER MRSHL 377.4, PFLY 307.5, APP1 339.5, APP2 339.6, DEP 315.5. ATIS 377.475 / 129.750. So the shipped facility file (TWR 251, GND 275.8) and `default_freq` (TWR 360.100, APP 340.775) are both stale; only PAR 282.5 agrees. The ATIS frequency is not in the frequency table at all |
| D3 | **LTAG identity and geometry inside crc-sync** | `icao.json`; facility `runwayStatus.airportIcao` and 3 `positionRadars.airport`; airspace centres (CZ 37.003333/35.425, RAPCON 36.998889/35.433056); PAR thresholds; instrumentation `homeAirports`; stereo routes; the `apt-config` key; **plus DCS's own centre and elevation at runtime** | No cross-check (I). The CZ and RAPCON centres differ by about 870 m (V, computed from the numbers above; whether that is deliberate per AIP is **?**) |
| D4 | **Runway course** | facility `endHeadingsTrue` 52.7/232.7 and `parApproaches.courseTrueDeg` 52.7/232.7 | Equal today. A comment says "equal to", with no test (V) |
| D5 | **Theater UTC offset** | `crc-sync/config/theaters.json` (14 theaters); `tools/miztoyaml/build_doc.py:388-397` (8) | **Normandy 0 vs 1** (V). miztoyaml lacks TheChannel, Kola, GermanyCW, Afghanistan and Iraq. No parity test |
| D6 | **TM projection** | `theaters.json` `tmCentralMeridianDeg`; `projection.py` (lon0, fe, fn, k0) | Only lon0 is mirrored and tested (`crc-sync/tests/theater-parity.test.mjs:6-19`). fe, fn and k0 exist only in Python (V). Not a conflict, but the PAR thresholds were derived by hand through the Python constants |
| D7 | **Carrier CVN-72 / UNION** | `efsp-carriers.json`; facility-carrier `hull` ×5; airspace `CVN-72-CCA hullId`; instrumentation `homeAirports.CARRIER: ["UNION"]` (a unit name, not a hull id); `sensor-specs carrierRadar.CVN_72`; miztoyaml `CVN_NAMES`; package `registry.carriers` | Three key spaces for one ship: hull id, unit name, DCS type (V) |
| D8 | **SAM table** | `tools/miztoyaml/sam.py`; `atobrief/data/sam_database.json` | Same 9 keys; SA-5 values match (V). No test |
| D9 | **Weapon short-code table** | `weapons.py` `_WEAPON_CAT`; `atobrief/public/js/loadout.js` `WEAPON_DB` | Kept in step by hand (comments on both sides, V) |
| D10 | **Transition altitude fallback** | `theaters.json` `defaultTransitionAltFt`; about 10 literals in crc-desktop | Equal today. `settings.js:34` claims the other files have no fallback of their own, which is false (V) |
| D11 | **PAR defaults** | `crc-sync/config/par.json`; `crc-desktop/.../par-model.js:22,29` | Equal today, no test (V) |
| D12 | **Aircraft type keys** | `sensor-specs.json` radar plus carrierRadar (51); `crc-desktop/app/data/aircraft-types.json` (51) | Same key set (V). Nothing keeps them in step |
| D13 | **Server config cached on the client** | `state/apt-config.json` vs localStorage `crc-desktop-settings` (`app.js:376-398`); `transitionAltFt` likewise | The client copy can outlive a server change if a frame is missed (I) |
| D14 | **Identity** | Casdoor; `pilot-registry.json` (sub, name, callsign); `{sub,name}` snapshots in plans, bookings and grading requests; `members.json` keyed by Discord id | Two key spaces. They are joined by an admin-set `casdoorSub` or **by a name guess** (`discord-client.js:295-352`, `fp-shared.js:20-28`, V). `graded_by` is a name string, not an id |
| D15 | **Weather for one mission** | .miz weather (miztoyaml's synthetic METAR); DCS runtime (`getAptWeather`); controller-typed `manualWx` (visibility, clouds); package raw METAR/TAF text | Not copies but four sources for the same day. Visibility and clouds are typed by hand because crc-sync reads no DCS cloud or visibility (V) |
| D16 | **Standing airspace** | `config/efsp-airspaces.json`; Board `airspaces.byTheater` after seeding | The Board copy governs after the first boot, so the file and the live registry diverge by design (I, the `seeded` key) |

Hand copies that **already have parity tests**: radio bands, the SRS protocol files, altimetry, airspace
validation, IFF, facility topology, block maps and more (`crc-desktop/tests/*-parity.test.mjs`, and crc-sync's
`radio-srs-copies-parity`, `theater-context`). **V** These are code shared between client and server, not reference
data. They belong to the "plain JS / shared modules" clean-up, not to this one.

### 2.1 Resolutions (decision D)

Checked against pydcs master `c6e16c8`, MOOSE master `c335881`, OurAirports and Wikipedia. The full tables with a
source and a confidence per row are in `docs/wip/SSOT-refdata-resolutions.md`, for the human to review. The
headlines:

- **miztoyaml's `AIRDROME_IDS` is wrong almost everywhere, not just in the five ICAO codes.** In Syria only id 16
  (Incirlik) matches pydcs; id 2 is Adana Sakirpasa, not Aleppo; Bassel Al-Assad is 21, not 4 (spot-checked, V).
  Raqqa and Qamishli are not DCS airdromes. Ids repeat across theaters, so the key must be `(theater, id)`.
- **Both copies are wrong for some fields**: Khalkhalah OS69, Qamishli OSKL. Several Syrian military fields have only
  DAFIF-style `OSnn` pseudo-codes, which refdata must flag as such.
- **`icao.json` has errors of its own**: Tel Nof LLEK (not LLTF), Sirri OIBS, Abu Musa OIBA, Liwa OMLW,
  Saint-Omer LFQN, Tinian PGWT; Krasnodar-Center's URKK belongs to Pashkovsky.
- **A possible live bug**: crc-sync matches `icao.json` keys by exact DCS name (`grpc-client.js:636`), and no Persian
  Gulf key equals a pydcs name ("Dubai Intl", "Al Dhafra AFB"). PG airfields may never get an ICAO today. This needs
  a `GetAirbases` dump from a live PG mission.
- **Normandy is 0** (MOOSE; miztoyaml's 1 is wrong). Every other `theaters.json` offset matches MOOSE.
  MarianaIslandsWWII's 10 and Kola's 3 are unconfirmed.
- **`CVN_NAMES`**: Stennis's DCS type is `Stennis`, not `CVN_74`; `CVN_76` and `CVN_77` are not DCS types.

---

## 3. Ownership map

| Data | Proposed owner | Fits the brief's table? |
|---|---|---|
| Login identity, Casdoor roles | Casdoor | Yes |
| Discord link (Discord id ↔ Casdoor sub) | **Casdoor**, as a user property (or the Discord login provider's id) | **Not today.** It lives as an optional `members.json` field plus a name guess (D14) |
| Guild membership, Discord roles, voice activity | **Discord** (upstream), cached by sourcedcs-web | **Missing from the table.** Discord is an owner in its own right; sourcedcs-web holds a cache, not a copy it may edit |
| Squadron assignment, role labels, vacations | sourcedcs-web (`members.json`) | Fits "records", but it is keyed by Discord id, not Casdoor id |
| Grades, progression, activity scores | sourcedcs-web | Fits "records, owned by the tracking tool". The tracking tool *is* sourcedcs-web |
| Airfield list, ICAO, DCS display names and airdrome ids per theater | **refdata** | Yes |
| Airfield position and elevation | **DCS** at runtime; refdata only for tools that run without DCS (miztoyaml, perf, atobrief) | **Partly.** DCS is the truth for what the aircraft fly over (the PAR TDZE already defers to it, `par-monitor.js:209-211`) |
| Runway ends, headings, thresholds, lengths, surface | **refdata** (DCS gives none) | Yes. perf step 3 is its first big consumer |
| Default facility frequencies, ATIS frequency | **refdata** | Yes, as defaults |
| Frequency changes at run time | **crc-sync** (`state/efsp-frequencies.json`, ADR 0131/0138) | **No.** This is live state layered over refdata |
| Standing airspace (AIP-derived) | **refdata** | Yes, as defaults |
| Airspace registry: MOAs added at run time, activation, bookings | **crc-sync** (ADR 0098: "the only writer and the only source of truth") | **No.** The table lists airspace as reference data |
| Carriers (hull, unit match, deck angle) | **refdata** | Yes |
| Theater facts (UTC offset, transition altitude, TM constants, extents) | **refdata** (`theaters.json` plus `projection.py`'s constants) | Yes |
| SAM systems, weapon CLSIDs and short codes, aircraft type labels | **refdata** | **Not named in the table**, but it is the same kind of data |
| Sensor specs, PAR, alerting and tuning files | **crc-sync `config/`** (they are tuning, not shared facts) | Stays put. Only crc-sync uses them, except the PAR defaults, which should come to the client over the wire |
| Terrain heights | crc-sync (cache built from DCS, ADR 0133) | Stays. It is derived from DCS, not shared reference data |
| In-game Z | **DCS**, read by crc-sync's mission clock (ADR 0079); never stored | **Replaces** "sim state service owns time" (decision A, section 4.3) |
| In-game L | derived: in-game Z plus refdata `utcOffsetHours`; never stored | Yes |
| In-game vs real time difference | **nobody**: not stored, not served | Decision A |
| Generated weather and forecast (intent) | new sim state service | Yes |
| Weather DCS is actually simulating (wind, QNH, temperature) | **DCS**, read by crc-sync | **Conflicts** with "sim state service owns weather" (section 4.3) |
| Visibility and clouds for the ATIS | today typed by controllers (`manualWx`); with a generator, the sim state service | Fits once the generator exists |
| Flight plans (DD1801) | sourcedcs-web | Yes |
| Strips, flight data, codes | crc-sync | Yes |
| ATO | **No server owner today** (atobrief holds it in memory; the file is on the user's disk) | **Gap.** The brief assumes a DB-backed owner. USMTF is the agreed interface (ADR 0078) |
| Bookings | sourcedcs-web | Yes |
| Doctrine text | MediaWiki | Yes. Nothing in the repo calls its API today |
| Reference data that only exists as runtime picks (DCS nav points, drawings, bullseye) | DCS mission | **Missing from the table.** These belong to the mission, not to refdata |

---

## 4. Conflicts with the brief

### 4.1 The database: a standalone Postgres

Decision C asks for a standalone database. The question left open was the engine. Standalone means its own
container, volume, credentials and backup, separate from the `mariadb:11` that Casdoor and the wiki share, so a wiki
upgrade or a Casdoor migration can never touch it.

**What it would hold, under the rule.** It holds live state and records whose owner needs queries, joins or
concurrent writers. It does not hold reference data (that is git files, section 4.5). Nothing working moves in for
tidiness:

1. **First occupant: the sim state service** (the generated weather and forecast, the brief's step 2). It is new,
   so there is nothing to migrate.
2. **Then sourcedcs-web's records**, for a concrete reason. The two-key identity join (D14) can only become a
   checked foreign key in a database. Today it is an admin field or a name guess. The files are members, grades,
   grading requests, plans and bookings.
3. **crc-sync's live state stays in JSON** until there is a concrete reason. Its seq/epoch sync log, strict start-up
   shape check, soak harness and freeze goldens are all built on it (ADR 0048, 0095), so moving it is the highest
   risk in the repo.

**MariaDB vs Postgres for this repo**

| Point | MariaDB | Postgres | Evidence |
|---|---|---|---|
| Per-owner isolation (own schema, own user, no writes elsewhere) | one database per owner plus per-database GRANTs | one schema per owner plus roles; `REVOKE` on `public` | Both do it (I, engine docs). Tie |
| Unit tests without a server | needs a running server or container for every `node --test` run | **PGlite**: Postgres compiled to WASM, in-process from npm, no server (`@electric-sql/pglite`, V via its docs) | All three Node suites run with no external service today and must stay cheap on CPU (standing rule). **Strong point for Postgres** |
| In-game times | `TIMESTAMP` covers only 1970-2038 (2106 from 11.5); in-game dates before 1970 (WWII maps) need `DATETIME`, which carries no time zone | `timestamptz` covers any mission date | EFSP times are in-game Zulu (ADR 0079). Ranges: I, engine docs. Point for Postgres |
| Document-shaped data (Board-like records, flight plans with nested legs) | `JSON` is `LONGTEXT` plus a validity check | `jsonb`, indexable | I, engine docs. Point for Postgres |
| Geometry (airspace, if it ever moves) | built-in spatial | PostGIS | Airspace stays in crc-sync (4.2), so this is weak |
| Ops: tools the squadron already runs | same image, the same `mariadb-dump` as `backup_mediawiki.sh` | new image, `pg_dump`, a second backup line | V for the existing script. Point for MariaDB, small |
| Memory on prod | about 70 MB idle (the current container: 68 MB, V) | similar when tuned small (I) | Prod: 1 vCPU, 2 GB RAM, about 1 GB available, swap already in use (V, 2026-11-28). Either fits; neither fits untuned |

**Recommendation: Postgres.** The deciding points are in-process testing through PGlite (no new test
infrastructure, no docker in unit tests) and `timestamptz` for in-game times. MariaDB's only real advantage is a
backup command we already run, and a standalone instance needs its own backup line either way.

**What this needs before the first occupant:**
- A Postgres service in `infra/docker-compose.yml` on the `internal` network only, with its own volume.
- A role and a schema per owner, created by an init script like `infra/init.sh`.
- A backup. I found no scheduled backup in the SSH user's crontab on prod (V); root's crontab and any host-level
  snapshot are **?**. `backup_mediawiki.sh` is manual.
- It stays **out** of `deploy.yml`'s scoped `docker compose pull`, because it is a third-party image (CLAUDE.md,
  "found the hard way").
- A prod memory check after it is added (`shared_buffers` and `max_connections` set small).

### 4.2 Airspace and frequencies have two layers, and crc-sync owns the live one

- The brief files airspace and frequencies under read-only reference data. In the repo:
  - **ADR 0098** made crc-sync's airspace store "the only writer and the only source of truth". sourcedcs-web keeps
    no copy and edits through crc-sync's API.
  - Live Syria also holds MOAs that were added at run time. **V**
  - **ADR 0131/0138** let controllers change and add frequencies at run time, each Facility its own.
- The right split, which matches the "every datum has one owner" rule:
  - **refdata owns the defaults**: AIP-derived standing airspace, the published frequencies.
  - **crc-sync owns the live layer**: additions, changes, activations, bookings.
  - This is the same `config/` → `state/` layering crc-sync already uses (ADR 0048). Only the location of the
    `config/` half moves.
- Do not try to make airspace read-only. Bookings and the MOA editor depend on it being writable.

### 4.3 Sim time is read from DCS and never stored; weather splits into intent and actual

**Time (decision A).** Only in-game Z and in-game L exist as data. The difference between in-game and real time is
never saved or served.

- **In-game Z: DCS owns it, crc-sync reads it.**
  - `GetScenarioCurrentTime` is polled every 5 s (`grpc-client.js:451`) and turned into Zulu by subtracting the
    theater's UTC offset (`mission-clock.js:137-143`). **V**
  - Clients get it as the `game-time` frame `{zuluMs, source}` (`ws-hub.js:354`). **V**
  - This is already the design (ADR 0079), so nothing changes here.
- **In-game L is derived, not stored**: in-game Z plus the theater's `utcOffsetHours`, a refdata fact.
  - crc-desktop shows Zulu only (I, no local-time conversion found).
  - atobrief converts with the package's own `local_offset_hours` (`atobrief/public/js/app.js:14,66`, V). That is a
    per-package copy of the theater offset that miztoyaml writes from its own table (D5). With refdata, miztoyaml
    writes refdata's value.
- **Check against the rule:**
  - **Nothing stores the offset as a value (V, grep).** But three places stamp both an in-game and a real time side
    by side:
    - `mission-session.json` (`startedAt`, `startedWallAt`);
    - every mutation-log line (`at`, `wallAt`, `mutation-log.js:101-110`);
    - the Board's `persistedWallAt`.
    - **V** for all three.
    - These are audit and persistence stamps, not an offset. Keep them, and make it a rule that no code derives the
      difference from them.
  - **When there is no DCS sample, the mission clock answers real time with `source: 'WALL'`**
    (`mission-clock.js:39,65`, V). Inside EFSP that is a designed fallback (ADR 0096, 0129).
    - It means real time is presented in the in-game slot, which is what decision A rules out for everyone else.
    - Any reader outside crc-sync must get "no in-game time" when the source is `WALL`, never a real time.
- **Readers outside crc-sync have no way in today.**
  - The time is only on the authenticated `/feed` WebSocket (V, no HTTP route serves it).
  - If the main page or the Discord bot are to show in-game Z/L, crc-sync needs one small read endpoint returning
    `{zulu, local, theater, source}`, with `local` computed from refdata and nothing when the source is `WALL`.
  - That is new, so it is listed, not designed, here.

**Weather: intent vs actual.**
- **What DCS is simulating is the truth for everything a pilot sees.**
  - ATIS wind and QNH come from DCS (`airport-weather.js`, `active-runway.js`).
  - If the CRC read wind from a sim state service, a stale or failed mission load would make the ATIS contradict
    the cockpit.
- So sim weather is two data items with two owners:
  - **Intent**: the generated weather and the METAR/TAF for the sim day. A future sim state service owns these (in
    the standalone database, 4.1). The main page, the Discord bot and atobrief read them.
  - **Actual**: what the running mission simulates. DCS owns this; crc-sync reads it.
  - Visibility and clouds are typed by controllers today (`manualWx`), because crc-sync reads no DCS cloud or
    visibility. With an intent owner, `manualWx` defaults from it.
- crc-sync can *compare* intent and actual and flag a mismatch ("mission weather is not today's"), a dark-cockpit
  alert. It must never *substitute* one for the other.
- How the intent reaches DCS is out of scope (decision B: the mission script and the generator are a draft). Note for
  that draft: DCS weather is fixed when the mission loads, so it means a .miz rewrite before load or a mission-start
  script (I).

### 4.4 Identity is not only Casdoor today

- Casdoor owns login and access roles.
- Discord owns guild membership, nicknames, the callsigns parsed from them, and the role names that map to
  squadrons. sourcedcs-web keys all of that by Discord id.
- "Other tools store only the user ID" needs **one** user ID. Today there are two, joined by an admin field or a
  name guess (D14). The brief should say which key wins:
  - **Recommended: the Casdoor `sub`, with the Discord id stored on the Casdoor user.**
  - It should also say that Discord stays an upstream owner of the roster.
- Out of scope by standing rule, for the record only: sourcedcs-web and atobrief decode JWTs without checking the
  signature (`sourcedcs-web/auth.js:115-146`). Ownership by "read it through the owner" assumes the owner's answer
  can be trusted.

### 4.5 "One read-only HTTP API" should be static files, not a service

- crc-sync must start without a network fetch:
  - Its reference data is baked into the image today.
  - Its `state/` rule stops start-up on any bad file.
  - Making it depend on a live API at boot adds a failure mode for no gain.
- miztoyaml and perf's build also run offline.
- **Proposal**:
  - A `refdata/` folder in this monorepo: JSON files plus a JSON Schema, validated in CI. perf already does exactly
    this with Ajv, a manifest and hashes (ADR 0153).
  - Consumed two ways:
    - **Build time**: images and packages copy the files in. crc-sync's `data/`, miztoyaml, perf
      `src/airfields/` and crc-desktop's bundle.
    - **Run time**: nginx serves the same files read-only, like perf (`/refdata/v1/...`, with an ETag). For browser
      tools such as atobrief's registry picker and sourcedcs-web's forms, and for anything outside the repo.
  - "One repo" is already true; a second repo would split one change into two PRs for no gain.
- **Version it.** A refdata change that renames a key is a breaking change for every consumer. Use a `schemaVersion`
  in the files and a path version in the URL.

### 4.6 Smaller points

- **Out of scope (decision B)**: the brief's DCS mission script, weather generator, "ATC tools" and "tracking
  tools" are a draft. In the repo, the ATC tools are crc-desktop and crc-sync, and the tracking is sourcedcs-web's
  grading and activity scores.
- **The ATO has no server-side owner.** The brief lists it as live state behind a database. Today it is a file on the
  user's disk, with USMTF as the interface (ADR 0078). Give it an owner only when a second tool needs to read it
  live.
- **The `state/` overlay breaks the "one owner" rule unless it is limited.**
  - Ops can override any shipped file in `state/` (theaters, facility, airspace, carriers).
  - Once refdata exists, a `state/` override of refdata is a second owner.
  - Either forbid overrides of refdata files, or document them as a deliberate, logged local patch.
- **Expandability.** Every hand table is LTAG-centred today (one facility, one carrier). The refdata schema must be
  keyed by theater, then airfield, then runway end from the start (Konya is already on the v3 list,
  `docs/parallel/v3-backlog.md`).

---

## 5. Migration plan for step 1 (reference data)

Each step is one small PR. They are ordered by risk, lowest first. "Breaks" is what a mistake in that step would
break.

**Step 0: delete dead copies (no consumer).**
- Remove `crc-desktop/app/data/icao.json`, `crc-desktop/app/data/airports.json` and the `airportsDb` load
  (`app.js:63,72,79-80`).
- Remove the unused `AIRPORT_RADAR_HEIGHT_M`/`SHIP_RADAR_HEIGHT_M` and the stored-but-unread `weather`
  (`app.js:55-56,64,315`).
- Decide what happens to `docs/atobrief/default_freq` (it disagrees with every other TWR value) and
  `data/rosethorn-f16v2.dtc`.
- **Breaks**: nothing, if grep is right. The `/data/*` route still serves `aircraft-types.json`. Check
  `crc-desktop/tests/static-data-json.test.mjs`, which lists the files.

**Step 1: create `refdata/` with a schema and CI, with no consumer yet.**
- Layout, one file per concern so no file becomes a god file:
  - `refdata/schema/*.schema.json`
  - `refdata/theaters.json`, the union of `theaters.json` and the projection constants
  - `refdata/airfields/<Theater>.json`: DCS display names, airdrome id, ICAO, runway ends
  - `refdata/carriers.json`, `refdata/frequencies/<Theater>.json`, `refdata/airspace/<Theater>.json`
  - `refdata/sam-systems.json`, `refdata/weapons/{clsid-names,short-codes}.json`, `refdata/aircraft-types.json`
- CI: Ajv validation plus cross-checks: every airspace centre near its airfield, every runway course equal at both
  ends, every frequency in band.
- Fill it from the **crc-sync copies**, which are the ones in live use. Resolve D1/D2/D5 by checking DCS
  (pydcs airdrome ids) and the AIP, and log each resolution in the file's `source` field.
- **Breaks**: nothing; it is unused.
- **Risk**: the drift is resolved wrongly. Per decision D, each resolution comes from pydcs, MOOSE or the AIP, is
  recorded with its source (section 2.1), and is reviewed by the human before step 1 merges.
- **Frequencies** take prod's live values as the new defaults (D2), since controllers set them deliberately
  (ADR 0131). The stale `default_freq` file is deleted.

**Step 2: miztoyaml.**
- Read airfields (by theater and airdrome id), UTC offsets, TM constants, SAM systems and weapons from `refdata/`.
  Delete the Python tables.
- **Breaks**:
  - Generated YAML changes. The ICAO codes for the 5 D1 fields change, and Normandy's offset becomes the agreed
    value.
  - Packages already made keep their old values, because packages carry data inline.
  - It is a human-run CLI, so nothing in prod breaks.
  - The tests in `tools/tests/` will need new expected values.

**Step 3: atobrief.**
- `sam_database.json` and `WEAPON_DB` are read from refdata (served static, or copied at image build).
- The registry editor can offer a refdata airfield/frequency picker that fills the package's inline registry.
  **The package keeps its inline copy**, because a brief must stay exactly what was briefed. Refdata is a source for
  filling it in, not a live link.
- **Breaks**: map threat rings if a SAM key is renamed (`app.js:399`, `views/view-ato.js:817`); the loadout decode if
  the short codes drift. Pin the key set with a test.

**Step 4: perf step 3.**
- Build `perf/src/airfields/` on refdata runway ends from the start, instead of the planned JSON of its own
  (`TOLD.md:1043`). This avoids creating copy number 8 before it exists.
- **Breaks**: nothing deployed yet. perf is public, so publishing runway data publicly is a decision. It is DCS and
  AIP-derived, but check it is fine to serve.

**Step 5: sourcedcs-web.**
- Flight-plan and booking forms get refdata ICAO and aircraft-type pickers instead of free text.
- `booking-resources.json` controller frequencies point at refdata frequency ids (or are retired with the legacy
  ranges).
- **Breaks**: old plans and bookings hold free-text values, so readers must still accept unknown values.
  crc-sync's flight-plan lookup reads `depAerodrome`/`destAerodrome`, so the ICAO normalisation must not change
  their shape.

**Step 6: crc-desktop.**
- Delete the hardcoded fallbacks (D10, D11): the transition altitude comes only from the `theater` frame; the PAR
  defaults come from the server (a frame field, or `GET` from crc-sync).
- Stop persisting `apt-config` and `transitionAltFt` into localStorage (D13).
- Aircraft type labels come from refdata, bundled at pack time.
- **Breaks**:
  - The wire: a new frame field needs `npm run wire:record` and a client release before the server relies on it
    (ADR 0103 gate).
  - The first-paint fallback: the client must still draw before the first `theater` frame, so keep exactly one
    fallback in `settings.js`.

**Step 7: crc-sync (highest risk, last).**
- `data/icao.json`, `theaters.json`, `efsp-carriers.json`, and the **default layer** of the facility frequencies,
  runway status, PAR thresholds and standing airspace come from refdata, copied into the image at build.
- Tuning files stay in `config/`.
- **Breaks**:
  - **Start-up.** `state/` is strict: a renamed key or id in a facility or airspace file stops the server.
    Rehearse this against a copy of prod `state/` before release (standing rule).
  - **Ids.** Positions, runway ids (`rwy-05`), hull ids and airspace ids are referenced by the persisted Board,
    the mutation log and Strips. Refdata must keep the existing ids verbatim; renaming them is a separate,
    migrated change.
  - **The seeded airspace.** The Board already holds its seeded copy (D16), so changing the refdata standing list
    does not change the live registry without a re-seed rule. Decide that rule before this step.
  - **The facility parity tests** in crc-desktop read `crc-sync/config/efsp-facility-*.json` by path. They move
    with the files.
  - **Wire protocol.** Ids in frames must not change. Run `wire:record`; a release is needed only if the scan
    moves.
  - **Docker context.** `crc-sync-docker.yml` builds from `crc-sync/`, so `refdata/` must be inside the build
    context (build from the repo root, or copy it in during the workflow).

**After step 1**, the sim state service (brief step 2) gets designed against section 4.3: intent owned there,
actual read from DCS, and a mismatch shown in crc-sync.

---

## 6. Not determined (and what would settle it)

- **MediaWiki**: its `LocalSettings.php` (DB wiring, API settings). Read it on prod. It does not affect step 1.
- **Casdoor**: whether prod logs in through Discord, which decides how often the name guess matches (D14). Check
  the Casdoor admin.
- **DCS names**: whether live mission display names match the `icao.json` keys on every theater. Compare a
  `GetAirbases` dump per map.
- **The CZ/RAPCON centres**: whether the 870 m gap between them is deliberate. Check AIP Türkiye LTAG.
- **Backups**: whether prod has any scheduled backup (root's crontab, a provider snapshot). This must be settled
  before the database holds anything.
