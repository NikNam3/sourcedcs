"""What a run reports for the human: one summary line per figure and panel on stdout, and every
table and grid as aligned text (extraction/out/<figure>-tables.txt) for the comparison with the
printed pages. Moved from extract.py; nothing here measures or checks."""
import panels


def summary(res):
    spec = res['spec']
    parts = [f"{n} unscaled" if panels.unscaled(spec['axes'][n]) else f"{n} resid {res['axes'][n]['resid']:.3f}"
             for n in sorted(res['axes'])]
    print(f"{spec['id']}: axes " + (', '.join(parts) or 'none') + ('' if res['panels'] else ', no panels (image only)'))
    for p in res['panels']:
        if p['type'] == 'curve_family':
            info = f"{len(p['curves'])} curves, {sum(len(c['points']) for c in p['curves'])} points"
        elif p['type'] == 'single_curve':
            info = f"1 curve, {len(p['points'])} points"
        elif p['type'] == 'scale_pair':
            info = f"{p['to']['name']} = {p['a']} * {p['from']['name']} + {p['b']}, drawn {p['to']['name']} {p['range']}"
        elif p['type'] == 'guideline_panel':
            info = ', '.join(f"{f} {len(ls)} lines" for f, ls in sorted(p['families'].items()))
        elif p['type'] == 'table':
            info = f"{len(p['rows'])} rows x {len(p['columns'])} columns"
        elif p['type'] == 'grid':
            shape = ' x '.join(f"{k['name']} {len(k['values'])}" for k in p['keys']) or 'no keys'
            info = f"{shape}, {len(p['cells'])} cells, {sum(c is None for c in p['cells'])} null"
        elif p['type'] == 'limit_line':
            pts = p['points']
            info = (f"{p['label']!r}, beyond {p['beyond']}, {len(pts)} points, "
                    f"{p['input']['name']} [{pts[0][0]}, {pts[-1][0]}]")
        else:
            info = ''
        print(f"  panel {p['id']} ({p['type']}): {info}")


def cell_text(v):
    return '-' if v is None else str(v)


def table_text(res, p):
    """One table as aligned text under a heading naming the sheet and its page, for the human
    comparison with the printed page (null cells print as '-')."""
    spec = res['spec']
    sheet = '' if spec['sheet'] is None else f" sheet {spec['sheet']}"
    head = [f"{c['name']}" + (f" ({c['unit']})" if c['unit'] else '') for c in p['columns']]
    body = [[cell_text(v) for v in r] for r in p['rows']]
    widths = [max(len(x) for x in col) for col in zip(head, *body)]
    fmt = lambda cells: '  '.join(c.ljust(w) for c, w in zip(cells, widths)).rstrip()  # noqa: E731
    out = [f"## {spec['figure']}{sheet}, page index {spec['page_index']} (printed {spec['printed_page']}): "
           f"{spec['id']} table {p['id']}, {len(p['rows'])} rows x {len(p['columns'])} columns", '',
           fmt(head), fmt(['-' * w for w in widths])]
    out += [fmt(r) for r in body]
    return '\n'.join(out) + '\n'


def grid_text(res, p):
    """One grid as aligned text: a row per combination of all keys but the last, a column per
    value of the last key (a grid with no keys is its one value)."""
    spec = res['spec']
    sheet = '' if spec['sheet'] is None else f" sheet {spec['sheet']}"
    keys = p['keys']
    inner = keys[-1]['values'] if keys else [None]
    outer = keys[:-1]
    head = [', '.join(k['name'] for k in outer) or '-'] + \
        [cell_text(v) if keys else p['value']['name'] for v in inner]
    combos = [[]]
    for k in outer:
        combos = [c + [v] for c in combos for v in k['values']]
    body = [[', '.join(str(v) for v in c) or '-'] + [cell_text(x) for x in p['cells'][i * len(inner):(i + 1) * len(inner)]]
            for i, c in enumerate(combos)]
    widths = [max(len(x) for x in col) for col in zip(head, *body)]
    fmt = lambda cells: '  '.join(c.ljust(w) for c, w in zip(cells, widths)).rstrip()  # noqa: E731
    keys_text = ' x '.join(f"{k['name']} ({k['unit']})" if k['unit'] else k['name'] for k in keys) or 'no keys'
    value = p['value']['name'] + (f" ({p['value']['unit']})" if p['value']['unit'] else '')
    out = [f"## {spec['figure']}{sheet}, page index {spec['page_index']} (printed {spec['printed_page']}): "
           f"{spec['id']} grid {p['id']}, {value} over {keys_text}", '', fmt(head), fmt(['-' * w for w in widths])]
    out += [fmt(r) for r in body]
    return '\n'.join(out) + '\n'


def tables_text(results):
    """Every table and grid of the run, per figure: {figure: text}."""
    by_fig = {}
    for res in results:
        for p in res['panels']:
            if p['type'] == 'table':
                by_fig.setdefault(res['spec']['figure'], []).append(table_text(res, p))
            elif p['type'] == 'grid':
                by_fig.setdefault(res['spec']['figure'], []).append(grid_text(res, p))
    head = (f"# Figure {{}} tables, one section per table or grid, from extraction/extract.py. Null cells print as '-'.\n"
            "# Compare each section with the page index named in its heading.\n\n")
    return {f: head.format(f) + '\n'.join(ts) for f, ts in by_fig.items()}
