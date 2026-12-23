# 0202: Drawn charts, navaids, danger areas, and areas active at all times

**Status.** Accepted (2026-12-23). [SOURCE-DEFINED]: `docs/superpowers/specs/2026-12-23-map-panels-design.md` §4. Extends
[0182](0182-airspace-lives-in-the-sot.md) (area types) and [0193](0193-published-points.md) (points).

## Context

The radar maps had only the airspaces a Position owns or somebody books. A controller's map also has the TMAs and control zones around, the airways,
the navaids and the prohibited, restricted and danger areas; and a traced airfield needs a place too.

## Decision

1. **What is only looked at is a chart; what decides something is a record.** The SOT's new domain `charts` (item `all`, key `<theater>/<NAME>`,
   sender `admin`) holds GeoJSON: `AIRSPACE` (`TMA`, `CTR`), `AIRWAYS` (`LOW`, `HIGH`), `AIRFIELD` (feature names from the aerodrome mapping
   standard ED-99). Nothing in crc-sync reads a chart: it hands them on at `GET /api/charts` (`src/charts/charts.js`; ETag, gzip), and a client
   fetches them once per connection. An airspace that is a record is never in a chart too: the import refuses it.
2. **A navaid is a published point** with `navaid` (VOR, VOR/DME, VORTAC, TACAN, DME, NDB; null for a waypoint), so a route and a direct take its
   name as they do a waypoint's. Its own source, or the next cycle of the waypoints would remove it.
3. **`DANGER`** is an area type, beside RESTRICTED. **`permanent`** says a restricted or danger area is active at all times: always hot, never
   booked, and needs no controlling Position. It warns, as a prohibited area does, and **only between its own limits**; before, a prohibited area
   warned at every altitude.
4. **On the maps**: TMAs and control zones like those of the airspaces; airways are one faint net, `Off`, `Low` or `High` (off by default: they were what crowded
   the mockup), a leg shared by several drawn once, and on a Center map cut to the controller's own airspace. Their names are in the tooltip, or
   on the map with the Names switch. A Center map has no aircraft on the ground.
5. **No published data in the repo** (0193 §6). `tools/aip_charts/read.py` reads AIP Türkiye's text to files outside it. An outline that follows
   something the text does not print (an FIR boundary), or has two sets of limits, is left out and named, never guessed.

## Does this duplicate an existing system?

Searched. `airspaces.all` holds what is owned or booked, with rules a drawn line has not. `points.published` takes the navaids. The areas go in with
`import-outlines.ts`, the navaids with `import-points.ts`; only the charts needed a new import. `terrain-grid.js` is the same kind of loader for a binary
grid; sharing it would join two formats in one file.

## Consequences

- An `AIRFIELD` chart is stored but not drawn yet: that comes with the first trace.
- A new import reaches a client at its next connection.
