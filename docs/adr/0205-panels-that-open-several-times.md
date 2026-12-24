# 0205: Panels that open several times

**Status.** Accepted (2026-12-23, human: "having multiple maps open at the same time is normal", "technically N PAR scopes need to work. (make
sure you don't duplicate any structure for that, we have many things that need to work for N facilities)"). Amends 0190, 0199 and 0201.

## Decision

1. **One mechanism.** A panel may be open several times: the first keeps the plain id, the others are `<id>-2`, `<id>-3`. `panel-copies.js` holds the
   ids and numbers, `dock-copies.js` opens and closes them, and the PANELS row shows a number per copy. Another such panel is one entry in
   `dock.js` `COPIES`, and keeps its state per panel, not per module.
2. **Maps** keep their own rule for what "the same map" is (type, field, Facility) and share the rest. An Approach map belongs to a Facility: its
   radars, its lists, its 60 NM.
3. **PAR.** Each panel has its own approach, flight, zoom and typed value. With no pick a panel leaves to the others what they show: a pick wins,
   then the panel opened first. It never drops an approach with a flight for a new arrival elsewhere. With one approach, all show it.
   The tab names the approach shown (`PAR 05 LTAG`), and follows it.
4. The alert, coast and runway-safety lists are switched per map. Ground maps have no runway-safety box (human).

## Does this duplicate an existing system?

It removes a duplicate: the maps' ids, numbers and place beside another panel moved into the shared files.
