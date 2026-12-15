"""Axis calibration from tick labels: the page's numbers, its grid lines, and the fit
pagePt = a * value + b (moved from geom.py). The transforms to_val and to_page stay in geom.py."""
import re

import geom

_GRID_CACHE = {}


def numbers(page):
    """Every word on the page that is a number: (value, centre x, centre y). A leading dot is a
    number too (B4-1's specific range ticks ".04" to ".28", the only such words on pages 300-389)."""
    out = []
    for w in geom.page_words(page):
        t = w[4].replace('–', '-').replace('−', '-')
        if re.fullmatch(r'-?(\d+(\.\d+)?|\.\d+)', t):
            out.append((float(t), (w[0] + w[2]) / 2, (w[1] + w[3]) / 2))
    return out


def gridlines(page):
    """Positions of straight horizontal and vertical lines (any width), for label snapping."""
    key = (id(page.parent), page.number)
    if key in _GRID_CACHE:
        return _GRID_CACHE[key]
    hs, vs = [], []
    for drawing in page.get_drawings():
        for it in drawing['items']:
            if it[0] != 'l':
                continue
            a, b = it[1], it[2]
            if abs(a.y - b.y) < 0.05 and abs(a.x - b.x) > 3:
                hs.append(a.y)
            if abs(a.x - b.x) < 0.05 and abs(a.y - b.y) > 3:
                vs.append(a.x)
    res = (sorted(set(round(h, 2) for h in hs)), sorted(set(round(v, 2) for v in vs)))
    _GRID_CACHE[key] = res
    return res


def fit_axis(page, axis_spec):
    """Calibrate one axis from its tick labels: pagePt = a * value + b.

    axis_spec: page ('x' | 'y'), label_band (the other coordinate's band the labels sit in),
    range (limits on the axis coordinate), ticks (the label values that must be found),
    snap (default true: snap each label to the nearest grid line within 2.5 pt),
    tick_lines (optional {value: page coordinate}, ruling Q15: a label whose glyphs sit off its
    line, B3-4's "±20"; each coordinate must be a grid line within TICK_LINE_TOL_PT, the value's
    label must lie within TICK_LABEL_TOL_PT of it, and the fit uses the coordinate).
    Returns {'a', 'b', 'resid'}."""
    which = axis_spec['page']
    assert which in ('x', 'y'), f"page must be x or y, not {which!r}"
    band = axis_spec['label_band']
    rng = axis_spec['range']
    expect = axis_spec['ticks']
    snap = axis_spec.get('snap', True)
    hs, vs = gridlines(page)
    lines = vs if which == 'x' else hs
    declared = _tick_lines(axis_spec, lines)
    pts = []
    for v, cx, cy in numbers(page):
        c_other, c_pos = (cy, cx) if which == 'x' else (cx, cy)
        if band[0] <= c_other <= band[1] and rng[0] <= c_pos <= rng[1]:
            if v in declared:
                assert abs(c_pos - declared[v]) <= TICK_LABEL_TOL_PT, \
                    f"tick_lines {v:g}: label at {c_pos:.2f} is {abs(c_pos - declared[v]):.2f} pt from " \
                    f"the declared line {declared[v]} (limit {TICK_LABEL_TOL_PT:g})"
                c_pos = declared[v]
            elif snap:
                near = [g for g in lines if abs(g - c_pos) < 2.5]
                if near:
                    c_pos = min(near, key=lambda g: abs(g - c_pos))
            pts.append((v, c_pos))
    vals = sorted(p[0] for p in pts)
    assert vals == sorted(float(t) for t in expect), \
        f"labels found {vals}, expected {sorted(expect)} (band {band}, range {rng})"
    n = len(pts)
    sv = sum(p[0] for p in pts)
    sp = sum(p[1] for p in pts)
    svv = sum(p[0] ** 2 for p in pts)
    svp = sum(p[0] * p[1] for p in pts)
    a = (n * svp - sv * sp) / (n * svv - sv * sv)
    b = (sp - a * sv) / n
    resid = max(abs(a * v + b - p) for v, p in pts)
    assert resid < 0.6, f"tick residual {resid:.2f} pt (label misassigned?)"
    return {'a': a, 'b': b, 'resid': resid}


TICK_LINE_TOL_PT = 0.05     # a declared tick line's coordinate against the page's grid line
TICK_LABEL_TOL_PT = 4.0     # a declared tick line's label centre against its coordinate


def _tick_lines(axis_spec, lines):
    """The axis's tick_lines as {float value: coordinate}, each a tick and on a grid line."""
    tl = axis_spec.get('tick_lines', {})
    assert isinstance(tl, dict), f"tick_lines must be a mapping {{value: page coordinate}}, not {tl!r}"
    ticks = {float(t) for t in axis_spec['ticks']}
    out = {}
    for v, c in tl.items():
        assert isinstance(v, (int, float)) and not isinstance(v, bool) and float(v) in ticks, \
            f"tick_lines value {v!r} is not one of the ticks {axis_spec['ticks']}"
        assert isinstance(c, (int, float)) and not isinstance(c, bool), f"tick_lines {v}: {c!r} is not a page coordinate"
        near = min((abs(g - c) for g in lines), default=float('inf'))
        assert near <= TICK_LINE_TOL_PT, \
            f"tick_lines {v}: no grid line within {TICK_LINE_TOL_PT:g} pt of {c} (nearest {near:.2f} pt)"
        out[float(v)] = c
    return out
