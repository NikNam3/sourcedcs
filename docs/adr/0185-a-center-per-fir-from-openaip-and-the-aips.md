# 0185: A Center per FIR, from openAIP and the AIPs

**Status.** Accepted (2026-12-18, built on `sm-s3`, ships in v2.6.0). Rulings H284, H308, H309, H310
(`docs/parallel/decisions.md`). Design `docs/wip/DES-OPENAIP.md`. [FAA-DERIVED]: JO 7110.65 4-3-4 (a Center gives the
releases where no approach control works), JO 7210.3 2-2-3 (consolidation within a facility). **Amends**
`docs/wip/DES-STATE-MODEL.md` §6.5: the hand-drawn `SYRIA-CENTER` (`ANKARA-FIR` once the airspace move ran,
[0182](0182-airspace-lives-in-the-sot.md)) gives way to real FIRs.

## Context

One hand-drawn area made all of the Syria map the Center's. A handoff between Facilities goes to the owner of the next
airspace along the course (`flight/receivers.js`), so with one Center every flight leaving Incirlik went to Ankara, also
into Syria or Cyprus, and nothing was ever nobody's. openAIP was to give the real Center airspace; its answer for the
map's nine countries (9 requests, 2026-12-18) held only Ankara, Istanbul, Nicosia above FL195, Ercan and Athens.

## Decision

1. **Every FIR on the Syria map is a Center**, one Facility with one Position (role `CTR`) each: Ankara (`CTR`, Facility
   `ANKARA`, renamed from `CENTER`), Istanbul `IST`, Nicosia `NIC`, Ercan `ERC`, Athens `ATH`, Damascus `DAM`, Beirut
   `BEY`, Tel Aviv `TLV`, Amman `AMM`, Baghdad `BAG`. Each owns its station frequency `<FIR>/CTR`. Outside every area is
   Class G and nobody's: the Cairo FIR's sea (openAIP has nothing for Egypt) and Nicosia below FL195.
2. **The outlines are built by hand-run Python** (`tools/fir_outlines/`, Shapely through nix), never by a service:
   openAIP's outline where it has one; else the AIP's sea lines and corners with Natural Earth's land borders; disputed
   air goes to the unit that serves it today (H308: the Golan to Tel Aviv, northern Cyprus to Ercan). The map is cut so
   every point is one FIR's or nobody's, neighbours share the same edge, and all outlines are simplified together to the
   SOT's 200 points. Each FIR's classes come from its AIP, two assumed and marked so (`spec.py`).
3. **The areas are hand records** (`origin` HAND), put by `sot/tools/import-outlines.ts` through the SOT's own `put`:
   the outlines are cut and simplified as one, so a later openAIP fetch is a rebuild and a compare, never a merge. No
   import op, no `handSet` writing. The import deletes the area it replaces first (the SOT refuses shared volume).
4. **Handoffs between the Centers need no topology:** the receiver is the owner of the next airspace (S2), so each file
   holds only its own `outbound` and `inbound` halves. **Consolidation stays inside a Facility** (Q18): one controller
   working several Centers holds several Positions.
5. **The Center takes an empty approach's airspace** (H284; `crc-sync/src/flight-runtime/approach-cover.js`): a
   Position of role AP that nobody holds is covered by the owners of the areas that cut its area out (`excludes`) in
   another Facility. While covered, a transfer to the approach is also one to the Center, a transfer from it also one
   from the Center, on the same terms; the Center gives the approach's releases and has its airspace. Never the
   tower's, Ground's or Delivery's work.
6. **openAIP is credited** where its data shows: the website's airspace pages and CRC's map credits ("Airspace ©
   openAIP"). The fetch tool (`sot/tools/openaip/fetch.ts`) is the only code that calls openAIP; its cache stays outside
   git.

## Considered

- **An `import` op that merges a new fetch into hand-edited records** (`origin` OPENAIP, `handSet`): the design's first
  form. Dropped: the outlines are no longer openAIP's alone, so there is nothing to merge field by field.
- **One transaction that swaps the old Center for the new areas:** more SOT code for a one-time step; the delete-first
  import leaves the Center without air for seconds, so it runs outside a mission.
- **Consolidating every Center into Ankara's `CTR`:** a file naming another Facility's Position, which Q18 forbids.

## Consequences

- Ten Centers appear in CRC's Facility lists. Each needs its frequency record in the SOT before its controllers see one.
- A Center left empty is a receiver nobody answers; the strip says "no receiver" only where no area is ahead.
- Another theater needs its own `spec.py` entry and a build; the import and the crc-sync side need nothing new.
