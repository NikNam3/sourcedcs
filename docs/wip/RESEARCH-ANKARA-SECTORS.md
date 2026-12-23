# Research: Ankara's real sectors, and combining them (2026-12-23)

Asked by the human: build the real sectors, with a mechanism to combine them as in real life. Ruled the same day: one Facility file; layers from the start; only neighbouring sectors combine; a combination is one controller holding several Positions. Design: `docs/superpowers/specs/2026-12-23-ankara-sectors-design.md`. Nothing is built.

## The sectors
Source: AIP Türkiye ENR 2.1 of 6 AUG 2026 (https://dhmi.gov.tr/AIPDocuments/LT_ENR_2_1_en.pdf; copy, trial script and map in
`/home/nklx/dev/personal/openaip-cache/aip-sectors-2026-12-23/`, outside git).

- Ankara ACC has **21 sectors**, not openAIP's 12 (which stop at 36°E). Measured: they fill the Ankara and Istanbul FIRs
  together with no gap and no overlap over 50 km².
- **One ACC works both FIRs.** Sectors 1, 2, 5, 6, 21 lie in the Istanbul FIR, 3, 4, 20 mostly.
- Each is layered LOWER / UPPER at FL325; 10, 11, 12, 13, 18, 19 LOWER / MIDDLE / UPPER at FL355 and FL375. Same outline in
  every layer. Note 7: the dividing level (FL325, 345, 355, 365) and the sectors change with traffic.
- Sectors that share one frequency list: 1-4 20 21 (119.300) | 5 6 (119.575) | 7 8 9 (124.075; 9 has its own list beside it) | 10 11 (125.025) |
  12 13 (124.125) | 14 15 (119.425) | 16 17 (120.275) | 18 19 (122.275). That these are the usual combinations is our
  inference; the AIP does not say so.
- EUROCONTROL lists four Ankara sector groups, East, North, South, West (reporting assumptions 6.42). Which sector is in which
  was not found, nor the list of real combined sectors.

## Combining
- JO 7210.3 6-1: sectors are designed with "a sector consolidation capability"; the position binder says which sector has the
  responsibility when combined.
- JO 7210.3 2-6-5 a: positions may be consolidated for activity and the people's qualifications. 2-2-3: one controller is
  responsible for each open position, consolidated ones included.
- JO 7110.65 2-1-24, Appendix A: a relief briefing; extra care when combining or decombining.
- JO 7110.65 2-1-17: combined sectors keep their frequencies; "(identification) CHANGE TO MY FREQUENCY (frequency)".
- Not found: how ERAM's own consolidation entry works.

## What the code has
- `consolidation` in a facility file (ADR 0110, H282): who covers an empty Position. Positions of one file only (Q18). It decides
  who answers, it does not join airspace: two sectors one person covers would still hand flights to each other.
- `flight/receivers.js`, `automation/way-ahead.js`: the next airspace is the next one of another *Facility*.
- `flight-runtime/lookups.js` `areas.areaAt`: the one place that says whose airspace a point is in; a combination belongs here.
