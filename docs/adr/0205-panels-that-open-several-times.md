# 0205: Panels that open several times

**Status.** Accepted (2026-12-23, human: "having multiple maps open at the same time is normal", "technically N PAR scopes need to work. (make
sure you don't duplicate any structure for that, we have many things that need to work for N facilities)"). Amends 0190, 0199 and 0201.

## Decision

1. **One mechanism.** A panel may be open several times: the first keeps the plain id, the others are `<id>-2`, `<id>-3`. `panel-copies.js` holds the
   ids and numbers, `dock-copies.js` opens and closes them, and the PANELS row has one `+`
   for another (2026-12-24; it was a number per copy, a row that grew); each closes by the X on its tab. Another such panel is one entry in
   `dock.js` `COPIES`, and keeps its state per panel, not per module.
2. **Maps** keep their own rule for what "the same map" is (type, field, Facility) and share the rest. An Approach map belongs to a Facility: its
   radars, its lists, its 60 NM.
3. **PAR.** Each panel has its own approach, flight, zoom and typed value. With no pick a panel leaves to the others what they show: a pick wins,
   then the panel opened first. It never drops an approach with a flight for a new arrival elsewhere. With one approach, all show it.
   The approach is picked in a dropdown (`station-select.js`), beside it the count of flights on the approaches not shown.
4. **AIRPORT.** Each panel has its own field and open sections. A new one starts on a field no other shows. It stays that field's
   over a sign-off or a lost link: while the field is not held it shows one that is, and goes back (2026-12-25). The same dropdown picks it. The map draws an extended centreline for each field shown, so none with no AIRPORT panel open.
   One opens by itself when a Position with an airfield's radar is taken, and all close when no airfield is held any more; between the two the
   controller's choice stands, over a lost link and a restart too (2026-12-24, human). The PIN button, which only held off the old closing with the
   radar, is gone.
5. **Tabs** name the station shown (`PAR 05 LTAG`, `AIRPORT LTAG`), and follow it (`station-panels.js`, which also keeps the open ones of PAR and AIRPORT).
6. The alert, coast and runway-safety lists are switched per map. Ground maps have no runway-safety box (human).

## Does this duplicate an existing system?

It removes a duplicate: the maps' ids, numbers and place beside another panel moved into the shared files.
