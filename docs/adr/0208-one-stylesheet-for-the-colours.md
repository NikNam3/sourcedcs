# 0208: One stylesheet for the colours

**Status.** Accepted (2026-12-23, human: "can I just change the complete background colours with just one variable?", "still do the style
consolidation"). Which theme is the default is still open.

## Context

There were two sets of greys (`--ui-*`, `--efsp-*`), about 290 colours written in place, a sign-on map with its own and dockview's navy.

## Decision

1. `css/theme.css` holds every ground, line and text colour. **A theme is `--bg`, `--text` and `--text-hi`**; boxes, lines and labels are mixed from
   them, and dockview's tabs take them too. `tests/theme.test.mjs` fails on a grey written anywhere else and on an unknown variable.
2. The themes: grey (as before), light, and **Black and White** (Settings, General), where the ground is one colour and all text another. It combines
   with light. The sign-on map is black in all of them.
3. Colours with a meaning (amber, red, RX and TX) are named once, and darker in light.
4. **The maps are not themed**: Center, Approach and tactical are full black in dark, Ground keeps its grass. Their colours stay in `map-style.js`.
5. The `*` of an uncorrelated beacon is 2.2 times the other position symbols and moved down by what the font draws it too high (0.29 of its size;
   letters 0.15), measured on the font in `tests/map-symbols.test.mjs`.
