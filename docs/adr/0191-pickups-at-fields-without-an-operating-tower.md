# 0191: Pickups at fields without an operating tower

**Status.** Accepted (2026-12-21). [FAA-DERIVED], JO 7110.65 4-3-4, 4-3-10, 2-3 (strip fields 14, 18), 10-3-1; AIM
5-1-15, 5-2-3, 5-2-7; `local` where marked. Plan `docs/wip/V26-PLAN-PICKUPS.md` (piece 1b of `docs/wip/DES-V26.md` §4),
the human's answers of 2026-12-21 (the plan's §11, Q1 to Q5). **Amends** ADR 0175 (§1 and §8: pickups now post).
**Replaces** H193's "1b keeps the overdue alarm" (§6 below).

## Context

ADR 0175 routed a filed plan from a field that is not a Facility's own tower field (a "pickup") but posted nothing.
Such a departure gets its IFR clearance from the facility with jurisdiction over the airspace it climbs into, by
radio or telephone, with a release that the clearance itself carries: "released for departure", a void time, or "hold
for release" with the expected delay (4-3-4 a, b, f; AIM 5-2-7). AIM 5-2-3 says the Chart Supplement names that
facility per uncontrolled airport. JO 7110.65 4-3-4's current lettering (read 2026-12-21): a Departure Release, b Hold
for Release (b 1 not valid until released, b 2 "include departure delay information"), c Release Times (c 2 the time
check), d EDCT, e CFR, f Clearance Void Times (f 1 the pilot advises within 30 minutes, f 2 the time check, f note: a
passed void time does not cancel the clearance).

## Decision

1. **Who receives a pickup plan** (`plans/routing.js`, `plans/field-owner.js`; the human's Q1, "as the FAA"):
   1. A file whose `planFields` names the field: its own towered field posts to its CD; any other field it names is a
      pickup and posts to the file's one AP, else its one CTR. Start-up refuses a file that receives a field it does
      not tower (or `"*"`) without exactly one AP, or with no AP and not exactly one CTR (`facility/checks.js`). This
      is the explicit per-field entry, the Chart Supplement's.
   2. Else the owner of the airspace over the field: the airspace reader's owners at the field's elevation (from the
      loaded mission), then every 1,000 ft above it up to 18,000 ft MSL, the first height that names an owner
      **(the search is `local`)**. One owner: an AP or CTR owner receives the pickup itself; any other owner (a
      tower's Position owning its surface area) hands it to its Facility's one AP, else its one CTR, because an IFR
      clearance off an uncontrolled field comes from approach control or the Center, never from a tower (4-3-4,
      AIM 5-2-3); no such Position: step 3. Several owners: logged once, then step 3.
      While the mission or the areas are not known the plan waits; nothing guesses.
   3. Else the catch-all file's (`"*"`) pickup target: a field the mission does not have (`ZZZZ`, a typo), or one
      nobody owns up to 18,000 ft (Class G).
2. **Posting.** A pickup posts through the one posting path (ADR 0175 §2, §3, §7): HELD by its target, a minted beacon,
   the plan FILED; no pickup flag, no Bay. An approach that is empty at post time is worked by the one Center covering
   it (H284): the pickup posts HELD by that Center, decided then and kept (a later sign-on at the approach moves
   nothing); its plan target stays the approach. Adoption counts the covering Center as the approach's Facility.
3. **Where it shows.** A flight on the ground that a Position works (holds, or is the plan target of while nobody
   holds it) and that is not coming in is outbound there (`flight/sections.js` step 2b).
4. **Clearance and release in one entry** (4-3-4 a, b 2, c, f). At a field without an operating tower, or none known
   (Q13), the clearance carries the release: `C REL`, `C REL VOID 1245`, `C REL @1240`, `C HFR 10M`. `HFR` names its
   expected delay (b 2) and takes no void time or release time (b 1, f). The suggestions offer `C REL`, `C REL VOID t`
   and `C HFR 5M` on the ground where the release is the clearance's. The plan's departure as filed decides "towered"
   before the clearing Position's own field, so approach clearing a satellite pickup gives the release. The time check
   (c 2, f 2) is the topbar Zulu clock; no prompt.
5. **Re-route.** A posted pickup whose plan now routes elsewhere moves (ADR 0175 §8) only when the new target is
   neither its holder nor a Center taking that approach's airspace while empty.
6. **Departure** (the human's Q2 and Q3). The world's `airborne` moves the surface from any ground state and is never
   refused: a departure without its release shows AIRBORNE with `HFR` or the passed void in amber, never corrected,
   no alert (ADR 0186). The pilot's "airborne" call off a field without an operating tower is the actual departure
   time on the strip (2-3 fields 14, 18; forwarded by 4-3-10): the clearance issuer may enter `AB` from any ground
   state there (writer `{ by: 'clearanceIssuer', untowered: true }`); at a towered field `AB` stays the runway
   owner's from the takeoff clearance. **No overdue alarm and no mark**: void + 30 min is overdue under AIM 5-2-7 and
   10-3-1 makes it a controller action; no STARS, ERAM or ASDE-X function raises it. The amber void time is the
   controller's cue, as on a paper strip. This replaces H193's "1b keeps the overdue alarm".
7. **The plan's own changes.** `X IFR` cancels a FILED plan too (AIM 5-1-15; effect row 3), and `cancelled` goes to
   the SOT. VFR to IFR (the human's Q4, H193 B12): a flight with no plan adopts the callsign's one free I/Y/Z plan its
   Facility receives inside the plan's window, on the first IFR clearance (row 11: `activate { planRef }`) or `IFR`
   typed by a controller (new row 36: `file { planRef }`), in the same item; the plan link follows the plan fact's
   planRef. Several plans or none: no adoption. Undo of `IFR` unlinks; undo of the adopting clearance stays refused
   once the SOT has the plan active (ADR 0175 R3a I1).
8. **Ships** (amended by [0222](0222-facsfac-nicosias-sectors-and-a-ships-own-area.md): it posts at the ship it names, when a facility file has her).
   The human's Q5: FACSFAC's work, deferred. A plan from a ship posts nowhere in v2.6.0, never at the
   catch-all; it is logged once (`plans/ship-departure.js`). A ship has no location indicator, and field 13 is four
   letters at most (the website and the SOT cut it), so a ship departure is filed `ZZZZ` with the ship in field 18
   `DEP/` (ICAO Doc 4444 App 2, items 13 and 18). The test is exactly that: field 13 `ZZZZ` and `DEP/` naming an
   aviation ship's hull number (CV, CVN, LHA, LHD, LPH and its number), a naval type of `config/naval-types.json` (its
   DCS type or name, with or without `USS`/`HMS`), or a ship unit of the running mission. `ZZZZ` with anything else
   is an unknown field (§1.3). The carrier hull config is not read: the carrier is off (H204).

## Consequences

- Pickups post from v2.6.0; with the shipped files a plan from a field no file names reaches the approach or Center
  that owns its airspace.
- A `state/` facility file that receives a field it does not tower now needs one AP or, without one, one CTR.
- No wire change (`npm run wire:record`: surface unchanged).
- Open: the field-blocked rule after a release (AIM 5-2-7 note; B9, deferred); ship plans with the carrier machine.
- Code: `crc-sync/src/flight-runtime/plans/{routing,field-owner,ship-departure,post,linked,adopt,plan-link}.js`,
  `flight-runtime/{approach-cover,lookups,index}.js`, `facility/checks.js`, `flight/sections.js`,
  `flight/grammar/clearance.js`, `flight/facts/{clearance,surface,surface-field,plan}.js`, `flight/writer-rules.js`,
  `flight/effects/{rows-service,rows-clearance}.js`, `flight/suggest/candidates.js`; walk
  `tests/flight-scenarios/pickup-untowered.json`.
