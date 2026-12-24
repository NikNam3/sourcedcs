# 0206: Sectors of several Centers, and one bay for a Center's sectors

**Status.** Accepted (2026-12-23, human: the plain numbers do not work once another Center has sectors; "is one bay per sector necessary?").
Amends 0177, 0178 and 0198.

## Decision

1. **A sector's name starts with its Center's letter** (`S15L`). crc-sync refuses at start a sector with no letter, or two Centers with the same
   (`facility/sector-names.js`). A bare number is typed and found only where it is unambiguous: inside its own Center.
2. **Sectors that combine share one bay** in the STRIPS panel, for one's own and combined ones alike. A flight stands in it once, worked as the
   sector that has it. Where the sector matters (FILE, `+`) the client asks once and keeps the last pick.
3. The header groups the runway ends by field.
