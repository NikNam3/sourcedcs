"""Guide-line checks added in step 2 (ruling Q3 of docs/wip/TOLD-STEP2-P1.md).

A guideline family with direction `free` (B3-1 and B3-2's drag index lines, which run against their
net direction by up to 20.8 pt but never cross) skips the monotonic check. Instead its lines must keep
their baseline order across the panel: at FREE_SAMPLES inputs evenly spaced over the frame, every two
lines that both cover the input, next to each other in baseline order, lie at least FREE_MIN_GAP_PT
page pt apart in that order."""
import geom

FREE_SAMPLES = 50
FREE_MIN_GAP_PT = 1.0


def input_span(spec, axes, panel_spec):
    """The panel frame's extent along the input axis, in input units, ascending."""
    inp = panel_spec['input']
    page_dir = spec['axes'][inp]['page']
    ends = sorted(geom.to_val(axes[inp], v) for v in (min(panel_spec['frame'][page_dir]),
                                                       max(panel_spec['frame'][page_dir])))
    return ends[0], ends[1]


def check_free_order(spec, axes, panel_spec, family, lines, kind='free'):
    """lines: [(output at the baseline, chart points)], sorted by the baseline output. Also run on every
    styled family (`kind` styled): a dash chained onto the neighbouring line would cross it."""
    out = panel_spec['output']
    min_gap = FREE_MIN_GAP_PT / abs(axes[out]['a'])
    lo, hi = input_span(spec, axes, panel_spec)
    for j in range(FREE_SAMPLES):
        t = lo + (hi - lo) * j / (FREE_SAMPLES - 1)
        here = [(n, geom.interp1(pts, t)) for n, (_, pts) in enumerate(lines) if pts[0][0] <= t <= pts[-1][0]]
        for (na, a), (nb, b) in zip(here, here[1:]):
            assert b - a >= min_gap, \
                f"family {family} ({kind}): lines {na} and {nb} (baseline order) are {(b - a) * abs(axes[out]['a']):.2f} pt " \
                f"apart at {panel_spec['input']}={t:.4f} (they must keep their baseline order, " \
                f"at least {FREE_MIN_GAP_PT:g} pt apart)"


# Styled families (supervisor ruling R-T6-1 and R-T6-2 for Task 6 of docs/wip/TOLD-STEP2-P1.md): a family
# written as a mapping, {direction, stroke, max_dash_pt, zero_edge}, is read from its own stroke only.
# B3-4 and B3-5 draw AIR TEMP INC dashed and DEC solid in one path and one pen; on B3-4 sheet 2 and B3-5
# sheet 2's time panel both families rise, so direction alone cannot tell them apart.
#
# The stroke is classified per drawn subpath before any chaining: a run of consecutive line items in one
# drawing, each starting where the one before ended (a PDF moveto starts the next run). A run no longer
# than max_dash_pt is a dash, a longer one solid. Per-segment length cannot do it here: the solid lines are
# drawn as segments of about 7 pt, shorter than the 12 pt dashes. Each family is then chained and joined
# from its own runs, so a dash that ends on a solid line (every INC line meets its DEC line at the
# baseline) never joins it.
#
# zero_edge: true adds the output-axis zero as a line of the family across the frame's input span: the
# frame edge the lines start from (the DEC line at 0 is the frame's bottom edge, which is not drawn as a
# line of its own). `count` counts the drawn lines only.
#
# drop_through: [[x, y], ...] drops the family's line through each page point (within DROP_TOL_PT; each
# point must drop exactly one line): a line that leaves the frame just before the baseline (B3-5 sheet 2's
# 60 nm DEC line reaches the top edge 0.08 °C short of it), which no rectangular clip can drop alone.

STYLED_KEYS = ({'direction', 'stroke'}, {'max_dash_pt', 'zero_edge', 'drop_through'})
DROP_TOL_PT = 1.0    # how near a drop_through point a line must pass
STROKES = ('solid', 'dashed')
# any: each line monotonic its own way (B3-4 sheet 2's distance DEC lines, near flat, rise at 60 to 100 nm and
# fall at 20 nm); the stroke, not the direction, tells the families apart
STYLED_DIRECTIONS = ('rises', 'falls', 'any')


def is_styled(families):
    """True when any family is written as a mapping; then every family must be."""
    if not isinstance(families, dict):
        return False
    styled = [isinstance(d, dict) for d in families.values()]
    assert all(styled) or not any(styled), "families must all be written as {direction, stroke} or none"
    return any(styled)


def drawn_runs(page, clip, width):
    """The page's drawn subpaths with a stroke width in `width`, in drawing order, each as the list of its
    segments with both ends inside `clip` and its full drawn length (pt)."""
    lo, hi = width
    out = []
    run, end = [], None
    for drawing in page.get_drawings():
        if not (lo <= (drawing.get('width') or 0) <= hi):
            if run:
                out.append(run)
            run, end = [], None
            continue
        # A run may go on into the next drawing: the PDF splits some paths there (B3-4 sheet 1's
        # 1000 lb DEC line), the next drawing starting where the last one ended.
        for it in drawing['items']:
            a = (it[1].x, it[1].y) if it[0] == 'l' else None
            if run and (a is None or a != end):
                out.append(run)
                run = []
            if a is None:
                end = None
                continue
            end = (it[2].x, it[2].y)
            run.append((a, end))
    if run:
        out.append(run)
    clipped = []
    for run in out:
        length = sum(((a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2) ** 0.5 for a, b in run)
        clipped.append(([(a, b) for a, b in run if clip.contains(a) and clip.contains(b)], length))
    return clipped


def stroke_segments(page, panel_spec, frame, width, stroke, max_dash):
    """panel_segments for one stroke: the segments of the runs of that stroke, frame lines dropped,
    a segment drawn twice kept once."""
    fys, fxs = frame.get('y', []), frame.get('x', [])
    out, seen = [], set()
    for segs, length in drawn_runs(page, geom.rect(panel_spec['clip']), width):
        if (length <= max_dash) != (stroke == 'dashed'):
            continue
        for a, b in segs:
            key = (a, b) if a <= b else (b, a)
            if key in seen:
                continue
            seen.add(key)
            if abs(a[1] - b[1]) < 0.05 and any(abs(a[1] - fy) < 0.4 for fy in fys):
                continue
            if abs(a[0] - b[0]) < 0.05 and any(abs(a[0] - fx) < 0.4 for fx in fxs):
                continue
            out.append((a, b))
    return out


def styled_families(spec, panel_spec):
    """Checks the styled families and returns {name: (direction, stroke, zero_edge)} and the dash limit."""
    import panels  # noqa: PLC0415 (panels imports this module)
    fams = panel_spec['families']
    dash = None
    out = {}
    for f, d in sorted(fams.items()):
        panels.check_keys(d, *STYLED_KEYS, prefix=f'families.{f}.')
        assert d['direction'] in STYLED_DIRECTIONS, \
            f"family {f}: direction {d['direction']!r} is not one of {STYLED_DIRECTIONS}"
        assert d['stroke'] in STROKES, f"family {f}: stroke {d['stroke']!r} is not one of {STROKES}"
        assert d.get('zero_edge', False) in (True, False), f"family {f}: zero_edge must be true or false"
        if 'max_dash_pt' in d:
            assert d['stroke'] == 'dashed', f"family {f}: only a dashed family takes max_dash_pt"
            assert dash is None, "only one family may set max_dash_pt"
            dash = panels.positive_number(d['max_dash_pt'], f'families.{f}.max_dash_pt')
        drops = d.get('drop_through', [])
        assert isinstance(drops, list) and all(isinstance(q, list) and len(q) == 2 for q in drops), \
            f"family {f}: drop_through must be a list of page points [x, y]"
        out[f] = (d['direction'], d['stroke'], d.get('zero_edge', False), drops)
    # A panel of solid families only (B6-1 and B6-2, styled for zero_edge) takes no max_dash_pt: every run is solid.
    solid_only = all(v[1] == 'solid' for v in out.values())
    assert dash is not None or solid_only, "a styled panel needs max_dash_pt on its dashed family"
    assert len({v[1] for v in out.values()}) == len(out), f"two families share a stroke: {sorted(out)}"
    return out, (0 if dash is None else dash)


def styled_guideline_panel(page, spec, panel_spec, axes):
    """guideline_panel for styled families: each family's lines come from its own stroke, must reach the
    baseline, run its direction, number its `count`, meet the baseline at distinct outputs and keep that
    order across the panel (check_free_order, the zero edge included)."""
    import panels  # noqa: PLC0415 (panels imports this module)
    inp, out = panel_spec['input'], panel_spec['output']
    base, count = panel_spec['baseline'], panel_spec['count']
    fams, dash = styled_families(spec, panel_spec)
    assert isinstance(count, dict) and set(count) == set(fams), \
        f"count keys {sorted(count) if isinstance(count, dict) else count} must be the families {sorted(fams)}"
    flt = panel_spec.get('filter', {})
    max_gap = panels.positive_number(flt.get('max_gap_pt', panels.JOIN_MAX_GAP_PT), 'filter.max_gap_pt')
    width = tuple(flt.get('stroke_width', panels.DEFAULT_WIDTH))
    page_dir = spec['axes'][inp]['page']
    k = 0 if page_dir == 'x' else 1
    frame = {a: list(v) for a, v in panel_spec['frame'].items()}
    frame[page_dir] = frame[page_dir] + [geom.to_page(axes[inp], base)]
    found = {}
    for f, (direction, stroke, _, drops) in fams.items():
        segs = stroke_segments(page, panel_spec, frame, width, stroke, dash)
        lines = panels.joined_lines(segs, k, flt.get('min_span_pt', panels.GUIDE_MIN_SPAN_PT), max_gap=max_gap)
        for q in drops:
            hit = [ln for ln in lines if geom.dist_to_polyline(q, ln) <= DROP_TOL_PT]
            assert len(hit) == 1, f"family {f}: drop_through {q} passes {len(hit)} lines (must be one)"
            lines = [ln for ln in lines if ln is not hit[0]]
        found[f] = []
        for ln in lines:
            if len(ln) < flt.get('min_points', 2):
                continue
            what = f"family {f} line starting at page ({ln[0][0]:.1f}, {ln[0][1]:.1f})"
            found[f].append((what, panels.to_points(spec, axes, inp, out, ln, what)))
    every = [p for ls in found.values() for _, p in ls]
    assert every, "no guide lines found"
    tol = panels.EDGE_TOLERANCE * (max(p[-1][0] for p in every) - min(p[0][0] for p in every))
    families = {}
    for f, (direction, _, zero_edge, _) in sorted(fams.items()):
        kept = []
        for what, pts in found[f]:
            a, b = pts[0][0], pts[-1][0]
            assert a - tol <= base <= b + tol, \
                f"{what} spans {inp} [{a:.4f}, {b:.4f}] and does not reach the baseline {base}"
            # near-flat lines (B3-4 sheet 2's DEC lines) may end up to MONO_TOL_PT page pt against the
            # family's direction, as check_monotonic allows within a line
            tol_out = panels.mono_tol(axes, out)
            way = direction if direction != 'any' else ('rises' if pts[-1][1] >= pts[0][1] else 'falls')
            rise = (pts[-1][1] - pts[0][1]) * (1 if way == 'rises' else -1)
            assert rise >= -tol_out, f"{what} does not run {way} with {inp} (net {rise:+.4f} {out})"
            panels.check_monotonic(pts, way, inp, what, tol_out)
            kept.append((geom.interp1(pts, min(max(base, a), b)), pts))
        assert len(kept) == count[f], f"family {f} ({direction}, {fams[f][1]}): {len(kept)} lines, expected count {count[f]}"
        if zero_edge:
            lo, hi = input_span(spec, axes, panel_spec)
            kept.append((0.0, [(lo, 0.0), (hi, 0.0)]))
        kept.sort(key=lambda e: e[0])
        for (b0, _), (b1, _) in zip(kept, kept[1:]):
            assert b1 > b0, f"family {f}: two lines meet the baseline at {out}={b0:.4f}"
        check_free_order(spec, axes, panel_spec, f, kept, kind='styled')
        families[f] = [panels.round_points(p) for _, p in kept]
    return {
        'id': panel_spec['id'], 'type': 'guideline_panel',
        'input': panels.quantity(spec, inp), 'output': panels.quantity(spec, out),
        'baseline': base,
        'families': families,
        'axes': {inp: panels.transform(spec, axes, inp), out: panels.transform(spec, axes, out)},
    }
