# 0217: Split pop-out windows and full screen

**Status.** Accepted (2026-12-25, human: "full screen mode for the main screen and each popout", "you cant subdivide pop outs"). Extends
ADR 0204.

## Decision

1. **A popped-out window can be split** like the main one: a tab dragged to a side of a group stands beside it. dockview does this since
   version 7; `dockview-core` goes from 5.1.0 to 8.11.1 (MIT; the paid package is a separate one and is not used).
2. The button in a group's header puts that group back; closing the window puts back all of them.
3. The splits come back after a restart. As in ADR 0204 the panels stand in the main window first (`dock-layout-popouts.js`), are popped out
   from there, and the window is then split as it was (`dock-popouts.js`). dockview's own restore is still not used: until its windows are
   open its groups stand nowhere, and a panel placed beside one in that time has no place.
4. **Full screen is Electron's**, not the page's: the page's own ends on Esc, which closes popups in CRC. The main window has a button in the
   top bar, a popped-out one a button in the header at its top right; F11 does the same. Each window comes back as it was, and a popped-out one
   keeps the place it had before it filled the screen.

## Approaches

- Updating dockview (chosen).
- A dockview of its own in every pop-out: a second docking system, with our own code to move a panel between windows.
- Patching 5.1.0: a private copy of the library.

## Does this duplicate an existing system?

No. There was no full screen code, and the splits are dockview's. `window-full-screen.js` is apart from `popout-window.js` because it also
serves the main window.
