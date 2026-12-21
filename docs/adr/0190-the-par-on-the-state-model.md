# 0190: The PAR on the state model

**Status.** Accepted (2026-12-21, built on `v26-par`, ships in v2.6.0). Plan `docs/wip/V26-PLAN-PAR.md`, with the human's
answers of 2026-12-21 (its §11) and the ledger of what was built (its last section). [FAA-DERIVED]: JO 7110.65BB 3-10-5 g
NOTE, 4-7-4, 5-4-5, 5-4-6, 5-7-1 d, 5-9-4 c, 5-10-2 b 1, 5-10-8, 5-10-9, 5-10-11..5-10-14, 5-12-2..5-12-4, 5-12-8..5-12-10;
FAA Order 8200.1D (flight inspection) ¶13, ¶17 h. **Supersedes** ADR 0112 (the PAR monitor on the Board), the Board parts
of ADRs 0116 and 0130, and H134 LT-RQ6 b (a landed PAR flight moved to GC by itself). ADRs 0123 and 0139 stand for the
scopes and the headings.

## Context

The PAR went with the old Board (H266 kept only its geometry). The state model (ADR 0177) holds flights as facts and
places, and the final controller's work on it is the same as any other Position's: offers along routes, check-in,
typed entries. What a PAR adds is its own sensor and the values it measures against.

## Decision

1. **A PAR is a field feature.** A runway end's `par` in the facility file (`{ tdzeFt|null, tchFt, dhFt, angleDeg }`)
   says the end has a PAR approach; a null TDZE is the threshold's DCS elevation (the terrain cache, as the APM reads it).
   The PAR Position is the Position with role PAR among the field's `positions`. N fields, N ends; no default anywhere
   (`config/par.json` lost `defaultGlideslopeDeg`, and a `state/par.json` carrying it stops start-up). The PAR glidepath
   stays separate from the ILS's `ends[E].glidepath`: commissioned on its own, moved by the controller, and the APM's must
   not move with it.
2. **The approach values are a place fact, `parApproach`, on the runway end** (8200.1D ¶17 h, H153): `TDZE n`, `TCH n`,
   `DH n`, `GPA n.nn`, `X <word>` to go back to the file's value, written by the field's PAR Position or whoever holds
   its hat (writer rule `fieldRole`). Limits as ADR 0130 (`flight/facts/place/par-values.js`). A mission load returns
   every value to the file's (Q4).
3. **A radar approach is announced, not cleared** (5-10-2 b 1, 5-9-4 c): `PA 05`/`SA 05` keep the lateral state and
   cancel no assigned speed (effect row 2 skips them, 5-7-1 d). **`BD`** (5-12-3) puts vertical in `GLIDEPATH`: no
   assigned altitude until the next one; the strip reads `GP`.
4. **The flight comes and goes by ordinary handoffs** along the facility file's routes: `AP → PAR` (exists), and
   `PAR → GC`, `PAR → LC`, `PAR → AP` (5-12-9 "contact ground/tower after landing", 5-10-14 the missed approach).
   Which of GC or LC takes a landed aircraft is the LOA's: both are offered, the controller types the one it names.
5. **The tower's landing clearance is obtained by LOA and landline; the system has no flow for it** (the human's ruling
   Q1; 5-10-13 a). PAR records the result: its `LD`/`TG`/`LA <end>` writes `surface` itself through the writer rule
   `radarFinal` (the control holder of a flight APPROACH_CLEARED on a PA or SA approach to a towered field, only for the
   approach's own end). `checkRunway` runs as for the tower's own entry. No request, no grant, no effect row.
   "Clearance not received" (5-10-13 b) is PAR typing nothing and giving the alternative.
6. **The runway owner is a party of a flight CLEARED_TO_LAND or LANDED on its runway** (3-10-5 g NOTE: the tower ensures
   separation on the landing runway): `visibility.js` reason `runway`, so the tower keeps a PAR arrival on its list from
   the recorded clearance until it is off the runway (Q6).
7. **The PAR is a sensor on the records** (`crc-sync/src/par/`): `approach.js` (the values in force, DA, course true and
   magnetic, the sensor state, the words of each value), `finals.js` (the worked flights: lateral APPROACH_CLEARED,
   MISSED_APPROACH or CLIMB_OUT on a PAR end, airborne, control HELD by or TRANSFER_AGREED from or to the field's PAR
   Position), `headings.js` (ADR 0139's needed and current headings, magnetic), `sampler.js` (the only state: plot,
   plot age, trail per worked flight; every other airborne return in the volume once, no identity, ADR 0059), and
   `geometry.js` (ADR 0112's measurement, its great circle `nav.js`'s).
8. **One frame, `par-picture`, every 500 ms, outside `deliverEfsp`** (ADR 0112 §7's reasons stand: a sensor's output,
   no seq, nothing to audit). A session holding a PAR hat gets the approaches of its fields, with only the flights its
   PAR hats hold or receive; others carry no id; a session that had approaches and has none gets one empty frame. The
   values travel in it resolved (defaults and terrain TDZE) with their words, so the client composes an entry without
   quoting the grammar; the place fact stays the stored truth.
9. **The panel draws and decides nothing** (`crc-desktop/app/public/js/panels/par/`, PANELS → PAR): approach and
   flight chips, the values (editable where the server's options say so, a refusal shown under the field), the readout,
   two scopes as ADR 0123 (red only above DA outside the controller's tolerance, amber `NO PLOT` at 3 s, an INOP scope
   orange-red with its reason; other returns grey and unlabelled, Q3). Tolerances and autoscale are each controller's
   settings (H116, H141). `flight-client-no-rules.test.mjs` scans `panels/par/`.
10. **No glidepath alert** (Q2): the FAA has no automated PAR glidepath alert; the cursors are the safety limits the
    final controller watches. MSAW's APM, ARV, ATPA and CA/MCI run on a PAR final as on any other.
11. **Two seams wait for the weather work** (`v26-wx`): `fieldWindOf(icao)` for the needed heading and `inUseOf(end)`
    for the approach order and the in-use mark, both `() => null` until wired in `src/app/par-wiring.js`.

## Consequences

- The PAR's calls are typed on the STRIPS command line; the panel has no call buttons (ADR 0178 §5).
- A PAR arrival first appears on the tower's list when PAR records the clearance; before that the tower knows of it by
  landline, as the LOA says.
- A hand-back from PAR to AP under 2,500 ft AGL agrees control only (4-7-4, M15), as for every military flight.
- Not built: the single frequency approach (ADR 0117), the carrier PAR (H204), conformance on a PAR final (none on the
  state model yet; `GLIDEPATH` and the PAR holder are its inputs when it comes back).
