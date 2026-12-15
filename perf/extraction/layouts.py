"""Shared table layouts (step 2, plan 1): `layout: <file>.<name>` in a spec panel.

extraction/layouts/<file>.yaml is a mapping from layout names to mappings of panel keys (a table's
column x ranges, row band, header band, rules kind). A panel that names one gets those keys merged
under its own: the panel's keys win, so a spec states only what differs (its rows, grids and text).
The layout is resolved when the spec loads, before the panel keys are checked, and the `layout`
key itself is removed. A grid_table then asserts the page's rules against the merged column edges
(check_rules, below), so a page whose table differs from the layout fails naming the column."""
import os

import yaml

HERE = os.path.dirname(os.path.abspath(__file__))
LAYOUTS = os.path.join(HERE, 'layouts')
FORBIDDEN = ('id', 'type', 'layout')   # a layout gives geometry; the spec names the panel
_CACHE = {}

RULE_TOL_PT = 1.0
RULE_KINDS = ('stroked', 'filled')   # stroked: `l` pieces and stroked rectangle sides (B4-3); filled: thin filled rectangles (B4-4, B4-5)
FILLED_RULE_MAX_PT = 1.5             # a filled rectangle at most this wide (and taller than wide) is a vertical rule


def load(file):
    if file not in _CACHE:
        path = os.path.join(LAYOUTS, f'{file}.yaml')
        assert os.path.exists(path), f"layout file {path} does not exist"
        with open(path) as f:
            data = yaml.safe_load(f)
        assert isinstance(data, dict) and data, f"layout file {file}.yaml must be a non-empty mapping of layouts"
        for name, lay in data.items():
            assert isinstance(lay, dict), f"layout {file}.{name} is not a mapping of panel keys"
            for k in FORBIDDEN:
                assert k not in lay, f"layout {file}.{name} may not set {k!r}"
        _CACHE[file] = data
    return _CACHE[file]


def resolve(panel_spec):
    """The panel with its layout's keys merged under its own; a panel with no layout as is."""
    if not isinstance(panel_spec, dict) or 'layout' not in panel_spec:
        return panel_spec
    ref = panel_spec['layout']
    assert isinstance(ref, str) and '.' in ref, f"layout must be '<file>.<name>', not {ref!r}"
    file, name = ref.rsplit('.', 1)
    data = load(file)
    assert name in data, f"layout {ref}: {file}.yaml has no layout {name!r} (it has {sorted(data)})"
    merged = dict(data[name])
    merged.update({k: v for k, v in panel_spec.items() if k != 'layout'})
    return merged


def vertical_rules(page, kind):
    """(x, y0, y1) of the page's vertical rules of one kind (RULE_KINDS)."""
    out = []
    for d in page.get_drawings():
        typ = d.get('type') or ''
        for it in d['items']:
            if kind == 'stroked' and 's' in typ:
                if it[0] == 'l' and abs(it[1].x - it[2].x) < 0.3 and abs(it[1].y - it[2].y) > 1:
                    out.append(((it[1].x + it[2].x) / 2, min(it[1].y, it[2].y), max(it[1].y, it[2].y)))
                elif it[0] == 're':
                    r = it[1]
                    out += [(r.x0, r.y0, r.y1), (r.x1, r.y0, r.y1)]
            elif kind == 'filled' and 'f' in typ and it[0] == 're':
                r = it[1]
                if r.width <= FILLED_RULE_MAX_PT and r.height > r.width:
                    out.append(((r.x0 + r.x1) / 2, r.y0, r.y1))
    return out


def check_rules(page, ps, columns):
    """A grid_table's rules against its columns: every vertical rule of the panel's `rules` kind over
    the row band lies within RULE_TOL_PT of a column edge, and every edge has one unless its column
    is `ruled: false` (a sub-column, B4-4's arrow Mach). Returns the number of rules checked."""
    assert ps['rules'] in RULE_KINDS, f"rules must be one of {RULE_KINDS}, not {ps['rules']!r}"
    x0, x1 = columns[0]['x'][0], columns[-1]['x'][1]
    b0, b1 = ps['row_band']
    edges = [(c['x'][0], c, 'left') for c in columns] + [(x1, columns[-1], 'right')]
    rules = [r for r in vertical_rules(page, ps['rules'])
             if x0 - RULE_TOL_PT <= r[0] <= x1 + RULE_TOL_PT and min(r[2], b1) - max(r[1], b0) > 0.5]
    for x, ya, yb in rules:
        e, c, side = min(edges, key=lambda e: abs(e[0] - x))
        assert abs(e - x) <= RULE_TOL_PT, \
            f"rule at x {x:.2f} (y {ya:.1f} to {yb:.1f}) is {abs(e - x):.2f} pt from the nearest column edge, " \
            f"the {side} edge {e} of column {c['name']} (limit {RULE_TOL_PT:g} pt): the page's table differs"
    for e, c, side in edges:
        if side == 'left' and c.get('ruled', True) is False:
            continue
        assert any(abs(r[0] - e) <= RULE_TOL_PT for r in rules), \
            f"column {c['name']}: no {ps['rules']} rule within {RULE_TOL_PT:g} pt of its {side} edge {e}"
    return len(rules)
