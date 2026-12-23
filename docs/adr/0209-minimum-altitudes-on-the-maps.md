# 0209: Minimum altitudes on the maps

**Status.** Accepted (2026-12-24, human: "1 yes"). Extends 0202. Research and sources: `docs/wip/DES-MVA.md`.

## Decision

1. **A minimum vectoring altitude (MVA) is a drawn chart**: kind `MINIMUM_ALTITUDES` in the SOT's `charts.all`, types `MVA` (an approach's) and `MIA` (a Center's, none
   yet), with `altitudeFt` (whole hundreds) and `labelAt`, the number's place inside the sector. As in 0202 a chart decides nothing: no warning and no refusal comes from it.
   JO 7110.65 5-6-3, visual approaches and VFR make flying below it lawful.
2. **The published chart where there is one.** `tools/aip_charts/mva.py` makes it from the numbers printed on the chart, typed by hand: arcs and radials, the radials by
   the chart's own variation. It checks the sectors against each other and prints what each altitude leaves over DCS's terrain. Published data stays out of the repo.
3. **On the map**: thin neutral lines, the number in hundreds of feet (`22`), as the FAA draws it. An Approach map shows the charts one of its own radars stands in;
   no field is named anywhere. The setting `MVA` is on for Approach maps and off for Center maps.
4. **The low altitude alert stays on the terrain**, as STARS's general terrain monitor is. With the MVA as its floor every departure and every final would alert.
5. **No low altitude alert for a flight that is not IFR** (JO 7110.65 5-14-7 a), unless its pilot asks for it: the controller with track control switches it on in the
   track panel (`LA ON`), as they switch one off. What a controller said wins over the flight's rules, until the track leaves the picture.

## Does this duplicate an existing system?

| New | Exists | Why |
|---|---|---|
| kind `MINIMUM_ALTITUDES` | the other kinds of chart | one more kind, same import, same sender |
| `mva.py`, `polar.py`, `terrain.py` | `read.py` (text), `tools/fir_outlines/` (FIRs, needs shapely) | the chart is a picture of arcs; plain Python is enough. The terrain file has a reader in crc-sync and one in crc-desktop; a test here reads the shipped file |
| `radar-minimums.js` | `radar-charts.js` | numbers instead of names, a rule of its own for which chart |
| the LA switch | the per-track inhibit | the same switch, now also from off to on |
