"""Grid ids checked against the page (step 2 plan 1, interface contract "B4-3 panel ids").

Figure B4-3's grids are named alt<ft>.di<n>.<name>, and cruiseIndex (src/core/figures/b4-3.ts) reads the
altitude and drag index from those ids alone. So a spec copied from another sheet with the right page
text but stale ids would extract cleanly and file a table under the wrong altitude or drag index. Every
B4-3 grid id must name the altitude of the page's own title ("Subsonic Cruise — 30,000 Feet"; "Sea
Level" is 0) and the drag index of its own table's "DRAG INDEX = n", the panel's `text`, which
grid_table has already matched against the page under text_clip."""
import re

import geom

B4_3 = 'B4-3'
# The title's em dash is three spaces in the page text.
TITLE_RE = re.compile(r'Subsonic Cruise\s+(?:Sea Level|(\d+(?:,\d{3})?) Feet)')   # 4000 and 8000 print no comma
DRAG_INDEX_RE = re.compile(r'DRAG INDEX = (\d+)')
ID_RE = re.compile(r'alt(\d+)\.di(\d+)\.')


def title_altitude_ft(page):
    """The altitude (ft) the page's B4-3 title prints; exactly one altitude must be printed."""
    found = {0 if m.group(1) is None else int(m.group(1).replace(',', ''))
             for m in TITLE_RE.finditer(geom.page_text(page))}
    assert len(found) == 1, f"the page prints {len(found)} Subsonic Cruise titles {sorted(found)}, not one"
    return found.pop()


def check(page, spec, ps, grids):
    """For figure B4-3: each grid id's altitude is the title's and its drag index the table's text."""
    if spec.get('figure') != B4_3:
        return
    altitude = title_altitude_ft(page)
    assert 'text' in ps, "a B4-3 table must name its 'DRAG INDEX = n' in text (checked under text_clip)"
    m = DRAG_INDEX_RE.fullmatch(' '.join(str(ps['text']).split()))
    assert m is not None, f"text {ps['text']!r} is not 'DRAG INDEX = n'"
    drag_index = int(m.group(1))
    for g in grids:
        ids = ID_RE.match(g['id'])
        assert ids is not None, f"grid {g['id']}: a B4-3 id is alt<ft>.di<n>.<name>"
        assert int(ids.group(1)) == altitude, \
            f"grid {g['id']}: names altitude {ids.group(1)} ft, the page title prints {altitude} ft"
        assert int(ids.group(2)) == drag_index, \
            f"grid {g['id']}: names drag index {ids.group(2)}, the table prints DRAG INDEX = {drag_index}"
