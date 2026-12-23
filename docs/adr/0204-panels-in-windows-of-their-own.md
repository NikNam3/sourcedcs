# 0204: Panels in windows of their own

**Status.** Accepted (2026-12-23, human: "pop out panels to new windows (for working with two screens)").

## Decision

1. Any dock panel goes into a window of its own by the button in its group's header, and comes back by the same button or by closing the
   window. dockview moves the panel's elements; `popout.html` runs nothing of the client. There is one set of modules, the main window's.
2. **Panel code asks `windows.js`, not `document` or `window`**, for listeners, lookups, the focused element and where a popup stands. A new panel
   that uses the bare ones works in the main window only.
3. The windows and their places come back after a restart. A saved layout always loads: its popped-out panels stand in the main window first and
   are popped out from there (`dock-layout-popouts.js`).
4. DISCONNECTED and DATA STALE show in every window. Their state is a class on the body, which every window copies.
5. MapLibre listens on the window it was made in; `maps/map-windows.js` gives a moved map the rest. It uses `map.handlers.handleWindowEvent`, which
   MapLibre does not document: check it when MapLibre is updated.

## Does this duplicate an existing system?

No. dockview's own floating groups stay inside the main window; its popout groups are what this uses, minus its restore.
