# 0215: The PAR scopes never zoom by themselves

**Status.** Accepted (2026-12-25). The human's rulings of 2026-12-25, made on the carrier's FINAL
panel and applied to the PAR. **Supersedes** the autoscale of H115 (ADR 0123 decision 2, ADR 0139's window paragraph, ADR 0190
§9 "Tolerances and autoscale") and the diamond of track style E for the flight shown. Those ADRs are not edited; the rest of them stands.

## Context

The PAR's window followed the aircraft: the range shrank with it, and the height grew on its own when it was high. So the
glidepath changed its slope on the screen, and the same distance from it looked bigger or smaller from one moment to the
next. The human: this "distorts the geometry dangerously". The wheel had the same fault, zooming range and height apart.
The panel also wrote as big numbers what the scopes draw.

## Decision

1. **The window changes only by the controller's hand.** It opens at 10 NM, 3,500 ft and ±2° (it was ±3°: every error looks half as big again now). No autoscale, no setting for
   it; another flight or approach leaves the window alone.
2. **The wheel zooms range and height together** (350 ft per NM always), so the glidepath's slope on the screen is the same
   at every zoom. Shift+wheel on the azimuth scope still zooms its angle. A double-click goes back to the first window.
3. **Past the top, bottom or side an aircraft is an arrowhead on the edge**, on both scopes. Past the range it is not drawn:
   the controller zooms out.
4. **What a scope shows is not written again**: no range, no deviation from the glidepath or the course, no window text.
   GS, VS, ALT (MSL, the scope is above TDZE) and the two headings stay.
5. **The flight shown is a small cross**, exact in both directions. **Its trail is five dots**, one per 0.2 NM: which way it is
   moving. The trail never turns red; red is where the aircraft is now. crc-sync sends 40 plots (`trailPlots`) for it.

## Consequences

- An aircraft handed over beyond 10 NM is off the scope until it comes in or the controller zooms out.
- A stored `parAutoscale` in a controller's settings is read by nothing.
