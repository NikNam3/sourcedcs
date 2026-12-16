"""Grids (step 2, plan 1): `grid_table`, a printed number table read into grid panels (ruling Q6 of
docs/wip/TOLD-STEP2-P1.md), and `declared_grid`, a grid whose cells the spec writes (Q5).

A grid_table is read like a `table` panel (panels._lines clusters the words of its row band into
lines, each word going to the column whose x range holds its centre), then:
- every text line is one declared row, in page order: a named row (`label` checked in the
  `label_column`), a run of `count` rows (their labels checked by the grids' row keys) or a
  `skip` line (its whole text checked, then dropped);
- the page's vertical rules over the row band must match the column edges (layouts.check_rules);
- each entry of `grids` becomes one grid panel: its row keys read their labels from a column
  (`from`, an outer key's label may be printed once per block), its last key may take its values
  from columns (`columns`, each checked against the header printed in `header_band`), and its
  cells are the numbers in those columns (or `column`) on the named rows. Blank markers are null;
  `cell_pair` and `part` take one half of a "fuel/descent" cell and `suffix` is stripped first."""
import math
import re

import geom
import grid_ids
import layouts
import panels

BLANKS = ('', '---', '----')
NUM_RE = re.compile(r'[+-]?\d+(\.\d+)?')
THOUSANDS_RE = re.compile(r'[+-]?\d{1,3}(,\d{3})+')

TABLE_KEYS = ({'id', 'type', 'row_band', 'columns', 'rows', 'grids', 'rules'},
              {'header_band', 'label_column', 'text', 'text_clip', 'drop_words'})
DECLARED_KEYS = ({'id', 'type', 'keys', 'value', 'cells'}, {'text', 'source'})
GRID_KEYS = ({'id', 'value', 'keys', 'rows'},
             {'column', 'cell_pair', 'part', 'suffix', 'rises_along', 'falls_along', 'tolerance'})
KEY_KEYS = ({'name', 'unit', 'values'}, {'from', 'columns', 'scale'})
VALUE_KEYS = ({'name', 'unit'}, set())


def number(text):
    """A printed number (plain, signed or with thousands separators) or None."""
    t = text.replace('–', '-').replace('−', '-')
    if NUM_RE.fullmatch(t):
        return float(t) if '.' in t else int(t)
    if THOUSANDS_RE.fullmatch(t):
        return int(t.replace(',', ''))
    return None


def _num(v):
    return isinstance(v, (int, float)) and not isinstance(v, bool) and math.isfinite(v)


def check_grid_keys(keys, where, extra=False):
    """Grid keys: a list of {name, unit, values}, names distinct, values strictly ascending numbers."""
    assert isinstance(keys, list), f"{where}: keys must be a list"
    for n, k in enumerate(keys):
        panels.check_keys(k, KEY_KEYS[0], KEY_KEYS[1] if extra else set(), prefix=f'keys[{n}].')
        vs = k['values']
        assert isinstance(vs, list) and vs and all(_num(v) for v in vs), \
            f"{where}: key {k['name']!r} values must be a non-empty list of numbers"
        assert all(b > a for a, b in zip(vs, vs[1:])), f"{where}: key {k['name']!r} values {vs} are not strictly ascending"
    names = [k['name'] for k in keys]
    assert len(set(names)) == len(names), f"{where}: key names {names} repeat"
    return math.prod(len(k['values']) for k in keys)


def grid_panel(gid, keys, value, cells):
    return {'id': gid, 'type': 'grid', 'keys': [{'name': k['name'], 'unit': k['unit'], 'values': list(k['values'])}
                                                for k in keys],
            'value': {'name': value['name'], 'unit': value['unit']}, 'cells': cells}


def declared_grid(page, spec, ps, axes):
    """A grid written in the spec, checked against the page by `text` (strings that must each appear
    in the page text, whitespace collapsed) or vouched for by `source` (what drawn labels it copies)."""
    panels.check_keys(ps['value'], *VALUE_KEYS, prefix='value.')
    size = check_grid_keys(ps['keys'], f"grid {ps['id']}")
    cells = ps['cells']
    assert isinstance(cells, list) and all(c is None or _num(c) for c in cells), "cells must be a list of numbers or null"
    assert len(cells) == size, f"{len(cells)} cells for keys of {size} combinations"
    assert ('text' in ps) != ('source' in ps), "a declared grid takes exactly one of text and source"
    if 'text' in ps:
        texts = ps['text']
        assert isinstance(texts, list) and texts and all(isinstance(t, str) and t.strip() for t in texts), \
            "text must be a non-empty list of strings"
        page_text = ' '.join(geom.page_text(page).split())
        for t in texts:
            assert ' '.join(t.split()) in page_text, f"text {t!r} is not on the page"
    else:
        assert isinstance(ps['source'], str) and ps['source'].strip(), "source must say what the cells are read from"
    return [grid_panel(ps['id'], ps['keys'], ps['value'], list(cells))]


def _columns(ps):
    cols = ps['columns']
    assert isinstance(cols, list) and cols, "columns must be a non-empty list"
    for n, c in enumerate(cols):
        panels.check_keys(c, {'name', 'x'}, {'ruled'}, prefix=f'columns[{n}].')
        x = c['x']
        assert isinstance(x, list) and len(x) == 2 and all(_num(v) for v in x) and x[0] < x[1], \
            f"column {c['name']!r} needs x: [x0, x1], not {x!r}"
        assert c.get('ruled', True) in (True, False), f"column {c['name']!r}: ruled must be true or false"
    for a, b in zip(cols, cols[1:]):
        assert a['x'][1] == b['x'][0], f"columns {a['name']!r} and {b['name']!r} are not contiguous"
    names = [c['name'] for c in cols]
    assert len(set(names)) == len(names), f"duplicate column names {names}"
    return cols


def _band_words(page, cols, band):
    """Words with their centre in the band and in the columns' x span, each given its column."""
    x0, x1 = cols[0]['x'][0], cols[-1]['x'][1]
    out = []
    for w in geom.page_words(page):
        cx, cy = (w[0] + w[2]) / 2, (w[1] + w[3]) / 2
        if x0 <= cx <= x1 and band[0] <= cy <= band[1]:
            col = next(c['name'] for c in cols if c['x'][0] <= cx <= c['x'][1])
            out.append({'text': w[4], 'x0': w[0], 'cy': cy, 'col': col})
    return out


def _rows(ps, lines, names):
    """Matches the text lines to the declared rows: {row name: [(y, {column: text})]}."""
    entries, band = ps['rows'], ps['row_band']
    assert isinstance(entries, list) and entries, "rows must be a non-empty list"
    total = 0
    for n, e in enumerate(entries):
        assert isinstance(e, dict), f"rows[{n}] is not a mapping"
        if 'skip' in e:
            panels.check_keys(e, {'skip'}, set(), prefix=f'rows[{n}].')
        else:
            panels.check_keys(e, {'name'}, {'label', 'count'}, prefix=f'rows[{n}].')
            assert not ('label' in e and 'count' in e), f"rows[{n}]: a run of rows (count) takes no label"
            cnt = e.get('count', 1)
            assert isinstance(cnt, int) and not isinstance(cnt, bool) and cnt >= 1, f"rows[{n}].count must be a positive integer"
        total += e.get('count', 1)
    named = [e['name'] for e in entries if 'name' in e]
    assert len(set(named)) == len(named), f"duplicate row names {named}"
    ys = ', '.join(f"{ln[0]['cy']:.1f}" for ln in lines)
    assert len(lines) == total, f"{len(lines)} text lines in row_band {band} (at y {ys}), rows declare {total}"
    rows, i = {}, 0
    for e in entries:
        if 'skip' in e:
            text = ' '.join(w['text'] for w in sorted(lines[i], key=lambda w: w['x0']))
            assert text == e['skip'], f"skip line at y {lines[i][0]['cy']:.1f} reads {text!r}, not {e['skip']!r}"
            i += 1
            continue
        n = e.get('count', 1)
        rows[e['name']] = [(ln[0]['cy'], {c: panels._text([ln], c) for c in names}) for ln in lines[i:i + n]]
        if 'label' in e:
            lc = ps.get('label_column')
            assert lc in names, f"row {e['name']} has a label, so label_column must name a column, not {lc!r}"
            got = rows[e['name']][0][1][lc]
            assert got == str(e['label']), f"row {e['name']} at y {lines[i][0]['cy']:.1f}: label {got!r}, not {e['label']!r}"
        i += n
    return rows


def _cell(gs, text, where):
    if 'cell_pair' in gs and text not in BLANKS:
        parts = text.split(gs['cell_pair'])
        assert len(parts) == 2, f"{where}: {text!r} is not a pair split by {gs['cell_pair']!r}"
        text = parts[gs['part'] - 1]
    if text in BLANKS:
        return None
    suffix = gs.get('suffix')
    if suffix is not None:
        assert text.endswith(suffix), f"{where}: {text!r} does not end in the suffix {suffix!r}"
        text = text[:-len(suffix)]
    v = number(text)
    assert v is not None, f"{where}: {text!r} is not a number or a blank marker"
    return v


def _check_row_keys(gid, rname, row_keys, lines):
    """Each row key's label on each row: printed (scaled) as the expected value; an outer key's
    label may be blank, if printed at least once per block of rows that share its value."""
    for i, k in enumerate(row_keys):
        stride = math.prod(len(r['values']) for r in row_keys[i + 1:])
        scale = k.get('scale', 1)
        printed = set()
        for r, (y, cells) in enumerate(lines):
            v = k['values'][(r // stride) % len(k['values'])]
            t = cells[k['from']]
            if t == '' and stride > 1:
                continue
            got = number(t)
            assert got is not None and abs(got / scale - v) < 1e-9, \
                f"grid {gid}: row {rname}[{r}] at y {y:.1f}: {k['name']} label {t!r} in column {k['from']}, " \
                f"expected {v}" + (f" (printed x {scale})" if scale != 1 else '')
            printed.add(r // stride)
        missing = sorted(set(range(len(lines) // stride)) - printed)
        assert not missing, f"grid {gid}: {k['name']} is printed on none of the rows of block(s) {missing} in {rname}"


def _monotone(gid, gs, keys, cells):
    """rises_along / falls_along: along that key the filled cells rise (fall), each step allowed to go
    against it by less than `tolerance` (value units; 0: strictly)."""
    names = [k['name'] for k in keys]
    way = 'rises' if 'rises_along' in gs else 'falls'
    along = gs[f'{way}_along']
    assert along in names, f"grid {gid}: {way}_along {along!r} is not one of its keys {names}"
    tol = gs.get('tolerance', 0)
    assert _num(tol) and tol >= 0, f"grid {gid}: tolerance must be a number >= 0"
    sign = 1 if way == 'rises' else -1
    i = names.index(along)
    n, stride = len(keys[i]['values']), math.prod(len(k['values']) for k in keys[i + 1:])
    for f in range(len(cells)):
        if (f // stride) % n:
            continue
        seq = [(keys[i]['values'][m], cells[f + m * stride]) for m in range(n) if cells[f + m * stride] is not None]
        at, rest = [], f
        for k in reversed(keys):
            at.insert(0, f"{k['name']}={k['values'][rest % len(k['values'])]}")
            rest //= len(k['values'])
        at = ', '.join(a for a, k in zip(at, keys) if k['name'] != along)
        for (ka, a), (kb, b) in zip(seq, seq[1:]):
            assert sign * (b - a) > -tol, f"grid {gid}: {a} at {along}={ka}, then {b} at {along}={kb} " \
                                          f"({at or 'its one run'}): does not {way[:-1]} along {along}" + \
                                          (f" within {tol}" if tol else '')


def _grid(gs, rows, names, header):
    panels.check_keys(gs, *GRID_KEYS)
    gid = gs['id']
    panels.check_keys(gs['value'], *VALUE_KEYS, prefix=f'grid {gid} value.')
    keys = gs['keys']
    check_grid_keys(keys, f"grid {gid}", extra=True)
    col_keys = [k for k in keys if 'columns' in k]
    row_keys = [k for k in keys if 'columns' not in k]
    assert len(col_keys) <= 1 and (not col_keys or keys[-1] is col_keys[0]), \
        f"grid {gid}: at most one key takes columns, and it is the last key"
    for k in keys:
        assert ('from' in k) != ('columns' in k), f"grid {gid}: key {k['name']} takes exactly one of from and columns"
        assert _num(k.get('scale', 1)) and k.get('scale', 1) > 0, f"grid {gid}: key {k['name']} scale must be positive"
        for c in k.get('columns', [k.get('from')]):
            assert c in names, f"grid {gid}: key {k['name']}: {c!r} is not a column"
    assert ('cell_pair' in gs) == ('part' in gs), f"grid {gid}: cell_pair and part go together"
    assert gs.get('part', 1) in (1, 2), f"grid {gid}: part must be 1 or 2"
    assert not ('rises_along' in gs and 'falls_along' in gs), f"grid {gid}: rises_along or falls_along, not both"
    assert 'tolerance' not in gs or 'rises_along' in gs or 'falls_along' in gs, \
        f"grid {gid}: tolerance applies only with rises_along or falls_along"
    rname = gs['rows']
    assert rname in rows, f"grid {gid}: rows {rname!r} is not a declared row (rows: {sorted(rows)})"
    lines = rows[rname]
    want = math.prod(len(k['values']) for k in row_keys)
    assert len(lines) == want, f"grid {gid}: {rname} has {len(lines)} rows, its row keys {want}"
    _check_row_keys(gid, rname, row_keys, lines)
    if col_keys:
        k = col_keys[0]
        cols, scale = k['columns'], k.get('scale', 1)
        assert 'column' not in gs, f"grid {gid}: key {k['name']} takes the columns, so no column"
        assert len(cols) == len(k['values']), f"grid {gid}: key {k['name']} has {len(k['values'])} values for {len(cols)} columns"
        assert header is not None, f"grid {gid}: key {k['name']} takes columns, so the panel needs header_band"
        for v, c in zip(k['values'], cols):
            nums = [x for x in (number(t) for t in header[c].split()) if x is not None]
            assert len(nums) == 1 and abs(nums[0] / scale - v) < 1e-9, \
                f"grid {gid}: column {c} header {header[c]!r} does not print {k['name']} {v}" + \
                (f" (x {scale})" if scale != 1 else '')
    else:
        assert gs.get('column') in names, f"grid {gid}: no key takes columns, so column must name one, not {gs.get('column')!r}"
        cols = [gs['column']]
    cells = [_cell(gs, cs[c], f"grid {gid}: row {rname}[{r}] at y {y:.1f}, column {c}")
             for r, (y, cs) in enumerate(lines) for c in cols]
    if 'rises_along' in gs or 'falls_along' in gs:
        _monotone(gid, gs, keys, cells)
    return grid_panel(gid, keys, gs['value'], cells)


def grid_table(page, spec, ps, axes):
    cols = _columns(ps)
    names = [c['name'] for c in cols]
    band = ps['row_band']
    assert isinstance(band, list) and len(band) == 2 and band[0] < band[1], f"row_band must be [y0, y1], not {band!r}"
    layouts.check_rules(page, ps, cols)
    assert ('text' in ps) == ('text_clip' in ps), "text and text_clip go together"
    if 'text' in ps:
        x0, y0, x1, y1 = ps['text_clip']
        ws = sorted((w for w in geom.page_words(page) if x0 <= (w[0] + w[2]) / 2 <= x1 and y0 <= (w[1] + w[3]) / 2 <= y1),
                    key=lambda w: (w[5], w[6], w[7]))
        got = ' '.join(w[4] for w in ws)
        assert got == ' '.join(str(ps['text']).split()), f"text_clip {ps['text_clip']} reads {got!r}, not {ps['text']!r}"
    header = None
    if 'header_band' in ps:
        hw = _band_words(page, cols, ps['header_band'])
        header = {c: panels._text([hw], c) for c in names}
    words = _band_words(page, cols, band)
    drop = ps.get('drop_words', [])     # words printed over the table (B4-5's sample path letters)
    assert isinstance(drop, list) and all(isinstance(d, str) for d in drop), "drop_words must be a list of strings"
    for d in drop:
        # a dropped word becomes a blank cell, null with no error: only words that are not numbers may go
        assert number(d) is None, f"drop_words {d!r} is a number: a printed number is never dropped"
        assert any(w['text'] == d for w in words), f"drop_words {d!r} matches no word in the row band"
    rows = _rows(ps, panels._lines([w for w in words if w['text'] not in drop]), names)
    grids = ps['grids']
    assert isinstance(grids, list) and grids, "grids must be a non-empty list"
    out = [_grid(gs, rows, names, header) for gs in grids]
    ids = [g['id'] for g in out]
    assert len(set(ids)) == len(ids), f"duplicate grid ids {ids}"
    grid_ids.check(page, spec, ps, out)
    unread = sorted(set(rows) - {gs['rows'] for gs in grids})
    assert not unread, f"rows {unread} are read by no grid"
    return out
