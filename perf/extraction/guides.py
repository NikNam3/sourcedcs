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


def check_free_order(spec, axes, panel_spec, family, lines):
    """lines: [(output at the baseline, chart points)], sorted by the baseline output."""
    out = panel_spec['output']
    min_gap = FREE_MIN_GAP_PT / abs(axes[out]['a'])
    lo, hi = input_span(spec, axes, panel_spec)
    for j in range(FREE_SAMPLES):
        t = lo + (hi - lo) * j / (FREE_SAMPLES - 1)
        here = [(n, geom.interp1(pts, t)) for n, (_, pts) in enumerate(lines) if pts[0][0] <= t <= pts[-1][0]]
        for (na, a), (nb, b) in zip(here, here[1:]):
            assert b - a >= min_gap, \
                f"family {family} (free): lines {na} and {nb} (baseline order) are {(b - a) * abs(axes[out]['a']):.2f} pt " \
                f"apart at {panel_spec['input']}={t:.4f} (they must keep their baseline order, " \
                f"at least {FREE_MIN_GAP_PT:g} pt apart)"
