"""Every machine of the deck crew with its states and changes, and the board in the middle: each machine is tied to the board and to nothing else. Writes everything.html.
nix shell nixpkgs#graphviz -c python3 -B everything.py · the carrier alone is ../2026-12-26-carrier-state-machines/everything.html"""
import html, importlib.util, json, re, subprocess, sys, textwrap
from pathlib import Path
sys.path.insert(0, str(Path(__file__).resolve().parent)); from board import BOARD, NAMES, PARTS, between, check, named as spelled, needs
HERE = Path(__file__).resolve().parent; OLD = HERE.parent / '2026-12-26-carrier-state-machines'
def load(folder, name):
    sys.path.insert(0, str(folder)); spec = importlib.util.spec_from_file_location(name, folder / 'machines.py'); mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); sys.path.pop(0); return mod
CREW = load(HERE, 'crew'); STEPS = CREW.STEPS; MACHINES = CREW.MACHINES; SHIP = [m for m in load(OLD, 'ship').MACHINES if m['id'] in 'BEDY']
# the carrier's rows name rows of the carrier's page, whose letters mean other machines there: these ties are written out
TIES = [('BTOWING', 'JWANTED', 'J2'), ('JRIDING', 'EGOING DOWN', 'J9'), ('EAT HANGAR', 'JIN HANGAR', 'J10'), ('EAT DECK', 'JCHOCKED', 'J12'), ('JIN HANGAR', 'EGOING UP', 'J11'), ('YLAUNCHING', 'QOPEN', 'Q1'), ('DFOUL', 'QOPEN', 'Q1'), ('RWATCHING', 'DREADY', 'R1'), ('RJET IN THE WIRES', 'DFOUL', 'R2')]
COLOR = dict(zip('MPQKHJATULGSRBEDYF', ['#1f6feb', '#8250df', '#c2410c', '#0a7ea4', '#a16207', '#15803d', '#0f766e', '#b91c1c', '#be185d', '#4338ca', '#7e22ce', '#92400e', '#3b8c6e', '#59636e', '#59636e', '#59636e', '#59636e', '#6b7280']))
WHO = {'P': 'bold', 'S': 'dashed', 'A': 'dotted'}
q = lambda s: '"' + s.replace('"', "'") + '"'
wrap = lambda s, n=24: '\\n'.join(textwrap.wrap(html.unescape(re.sub(r'<.*?>', '', s)).replace('"', "'"), n))
GRAPH = 'digraph{rankdir=LR;compound=true;nodesep=.3;ranksep=1;fontname="Arial";node[shape=box,style="rounded,filled",fillcolor=white,fontname="Arial",fontsize=15];edge[fontname="Arial",fontsize=9,arrowsize=.7];'
PLUG = 'TULGSR' # these stand inside the Job, in the place of its state WORKING
check(MACHINES); assert all(between(a[0], b[0]) for a, b, _ in TIES), [t for t in TIES if not between(t[0][0], t[1][0])]
PLAIN = lambda t: re.sub(r'\s*\((?:[A-Z]\d+(?:, )?)+\)', '', t) # the numbers of other machines' rows are on the detailed page
drawn = {}
for m in MACHINES + SHIP:
    i, c, isShip = m['id'], COLOR[m['id']], m in SHIP
    o = [GRAPH]; o.append(f'subgraph cluster_{i}{{label={q(("Carrier: " if isShip else i + "  ") + m["name"])};fontsize=34;fontcolor="{c}";color="{c}";penwidth=3;style="rounded,filled{",dashed" if isShip else ""}";fillcolor="{c}12";node[color="{c}"];edge[color="{c}",fontcolor="{c}"];')
    o += [f'{q(i + s)}[label={q(s)}{",peripheries=2" if s in m["end"] else ""}];' for s in m['states']]
    o.append(f'{q(i + "_")}[shape=circle,label="",width=.2,fillcolor="{c}"];')
    if all(r[1] for r in m['rows']) and m['start']: o.append(f'{q(i + "_")}->{q(i + m["start"])}[style=dashed];')
    for r in m['rows']:
        o.append(f'{q(i + (r[1] or "_"))}->{q(i + r[2])}[style={WHO[r[3]]},label="{"" if isShip else r[0] + ": "}{wrap(PLAIN(r[4]))}"];')
    drawn[i] = '\n'.join(o) + '}}'
inside = '\n'.join(drawn.pop(k)[len(GRAPH):-1].replace('fontsize=34', 'fontsize=26', 1) for k in PLUG); job = next(m for m in MACHINES if m['id'] == 'Q'); first = {m['id']: m['start'] for m in MACHINES}
qs = drawn['Q'][:-2].split('\n'); keep = [l for l in qs if '"QWORKING"' not in l]; c = COLOR['Q']
slot = f'subgraph cluster_W{{label="WORKING   one of these six machines stands here, by the kind of job";labeljust=l;fontsize=26;fontcolor="{c}";color="{c}";penwidth=4;style="rounded,dashed,filled";fillcolor="#fffaf3";margin=22;{inside}}}'
row = {r[0]: r for r in job['rows']}; mid = 'L'
def tied(n, a, b, more): r = row[n]; return f'{a}->{b}[id="Q{r[1]}->Q{r[2]}",penwidth=3,arrowsize=1.2,fontsize=12,style={WHO[r[3]]},label="{n}: {wrap(PLAIN(r[4]))}"{more}];'
ends = [tied('Q4', '"QREADY"', q(mid + '_'), ',lhead=cluster_W'), tied('Q7', q(mid + 'TAKING BACK'), '"QDONE"', ',ltail=cluster_W'), tied('Q5', q('SLAUNCHED'), '"QPAUSED"', ',ltail=cluster_W'), tied('Q6', '"QPAUSED"', q('RCLEARING'), ',lhead=cluster_W,constraint=false'), tied('Q10', q('TBAR OFF'), '"QBROKEN OFF"', ',ltail=cluster_W')]
ends += [f'"QREADY"->{q(k + "_")}[style=invis];' for k in PLUG if k != mid]
body = '\n'.join(keep); drawn['Q'] = (body + slot + '\n'.join(ends) + '}}')
# each machine is laid out by Graphviz on its own, then they stand left and right of the board
COLUMNS = [['Q', 'BYF', 'DE'], ['P', 'M', 'K', 'H', 'J', 'A']]; GAP, SIDE, WIDE = 45, 230, 1420 # WIDE: the board
run = lambda text, form: subprocess.run(['dot', '-T' + form], input=text, capture_output=True, text=True, check=True).stdout
svgs, size, box = {}, {}, {}
for i, text in drawn.items():
    raw = run(text, 'svg'); size[i] = tuple(map(float, re.search(r'width="([\d.]+)pt" height="([\d.]+)pt"', raw).groups()))
    raw = re.sub(r'<g id="([^"]*)" class="(node|edge)[^"]*">\s*<title>(.*?)</title>', lambda g: f'<g class="{g[2]}" data-n="{g[1] if "gt;" in g[1] else g[3]}">', raw[raw.index('<g id="graph'):raw.rindex('</svg>')], flags=re.S); raw = re.sub(r'<g id="[^"]*" class="cluster">\s*<title>cluster_(.)</title>', r'<g class="cluster" data-m="\1">', raw); raw = re.sub(r'<title>.*?</title>', '', raw, flags=re.S)
    svgs[i] = re.sub(r'<polygon fill="white" stroke="none"[^>]*/>', '', raw, count=1)
    for nd in json.loads(run(text, 'json'))['objects']:
        if nd['name'] == 'cluster_W': x0, y0, x1, y1 = map(float, nd['bb'].split(',')); box['QWORKING'] = [i, (x0 + x1) / 2 + 4, size[i][1] - 4 - (y0 + y1) / 2, (x1 - x0) / 2, (y1 - y0) / 2]
        if 'pos' in nd: x, y = map(float, nd['pos'].split(',')); box[nd['name']] = [i, x + 4, size[i][1] - 4 - y, float(nd['width']) * 36, float(nd['height']) * 36]
rowh = lambda r: max(size[i][1] for i in r); rowwide = lambda r: sum(size[i][0] for i in r) + 90 * (len(r) - 1)
heights = [sum(map(rowh, c)) + GAP * (len(c) - 1) for c in COLUMNS]; h, x, at = max(heights), 0, {}
for c, tall in zip(COLUMNS, heights):
    y, more, wide = 0, (h - tall) / max(1, len(c) - 1), max(map(rowwide, c))
    for r in c:
        left = x + (wide - rowwide(r)) / 2
        for i in r: at[i] = (left, y); left += size[i][0] + 90
        y += rowh(r) + GAP + more
    x += wide + SIDE + WIDE + SIDE
w = x - 2 * SIDE - WIDE; assert set(at) == set(drawn)
X0 = max(rowwide(r) for r in COLUMNS[0]) + SIDE; X1 = X0 + WIDE; text = lambda x, y, size, t, more='': f'<text x="{x:.0f}" y="{y:.0f}" font-size="{size}"{more}>{html.escape(t, quote=False)}</text>'
step = (h - 150 - 100 * len(PARTS)) / len(BOARD); y, rows = 130, ''
board = f'<rect x="{X0:.0f}" y="0" width="{WIDE}" height="{h:.0f}" rx="26" fill="#fffbe9" stroke="#8a6d00" stroke-width="6"/>' + text(X0 + WIDE / 2, 82, 62, 'The deck board', ' text-anchor="middle" font-weight="700" fill="#5f4b00"')
for part, title, note in PARTS:
    board += text(X0 + 40, y + 62, 42, title, ' font-weight="700" fill="#5f4b00"') + text(X1 - 40, y + 62, 28, note, ' text-anchor="end" fill="#6b6b6b"'); y += 84
    for e in (e for e in BOARD if e[1] == part):
        rows += f'<g class="entry" data-w="{e[3]}" data-r="{e[4]}"><rect x="{X0 + 30:.0f}" y="{y:.0f}" width="{WIDE - 60}" height="{step - 10:.0f}" rx="10" fill="#fff" stroke="#c9b458" stroke-width="2"/>' + text(X0 + 52, y + step * .37, 31, e[2], ' font-weight="700"') + text(X0 + 52, y + step * .74, 22, f'written by: {spelled(MACHINES, e[3])}', ' fill="#a23b00"') + text(X0 + WIDE * .33, y + step * .74, 22, f'read by: {spelled(MACHINES, e[4])}', ' fill="#0b4f8a"') + '</g>'; y += step
    y += 16
wires = ''
for c, left in ((COLUMNS[0], True), (COLUMNS[1], False)):
    for r in c:
        for no, i in enumerate(r):
            (x0, y0), (wi, he) = at[i], size[i]; edge, isNext = (X0 if left else X1), no == len(r) - 1 or not left
            path = f'M{x0 + wi if left else x0:.0f},{y0 + he / 2:.0f}H{edge + (-16 if left else 16):.0f}' if isNext else f'M{x0 + wi / 2:.0f},{y0 + he:.0f}V{y0 + rowh(r) + 14 + 16 * no:.0f}H{edge - 16:.0f}'
            wires += f'<path class="wire" data-m="{i}" d="{path}" stroke="{COLOR[i]}" marker-start="url(#a)" marker-end="url(#a)"/>'
TIED = {k + step: ([w + st for w, st, _ in waits if w != 'claim'], ''.join(sorted({w for w, _ in tasks}))) for k, steps in STEPS.items() for step, (tasks, waits) in steps.items()}
for step, (states_, _) in list(TIED.items()):
    for st in states_: TIED.setdefault(st, ([], ''))[0].append(step)
svg = f'<svg viewBox="0 0 {w:.0f} {h + 40:.0f}"><defs><marker id="a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="context-stroke"/></marker></defs>' + ''.join(f'<g transform="translate({at[i][0]:.1f} {at[i][1]:.1f})">{svgs[i]}</g>' for i in drawn) + wires + board + rows + '</svg>'; h += 40
n, states = sum(len(m['rows']) for m in MACHINES), sum(len(m['states']) for m in MACHINES)
(HERE / 'everything.html').write_text(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deck crew: everything in one diagram</title>
<meta name="claude:search" content="One large diagram of all state machines of an aircraft carrier's deck crew: every state and change, and the shared board that each machine writes and reads, to zoom, drag and click. A state chart, wiring diagram.">
<style>:root{{color-scheme:light}}body{{margin:0;height:100vh;overflow:hidden;background:#fff;color:#1b2329;font:14px Arial,sans-serif;touch-action:none}}svg{{position:absolute;left:0;top:0;transform-origin:0 0;width:{w}px;height:{h}px;cursor:grab;user-select:none}}.cluster,.node,.entry{{cursor:pointer}}.wire{{fill:none;stroke-width:9}}.on .cluster,.on .node,.on .edge,.on .wire,.on .entry{{opacity:.13}}.on .hit{{opacity:1!important}}.on .isw>rect{{stroke:#d9480f;stroke-width:7;fill:#fff1e8}}.on .isr>rect{{stroke:#1864ab;stroke-width:7;fill:#eaf4ff}}.on .isw.isr>rect{{stroke:#6741d9;fill:#f3f0ff}}.sel path,.sel polygon{{stroke:#d9480f!important;stroke-width:5;fill:#ffd8a8}}.w{{color:#c2410c}}.r{{color:#1864ab}}p{{position:fixed;left:12px;bottom:8px;margin:0 12px 0 0;padding:6px 10px;background:#fffd;border:1px solid #bbb;z-index:1}}</style></head><body>
<p>{len(MACHINES)} machines, {states} states, {n} changes, {len(at)} ties: each box to the board, none to another. Click a box: what it <b class="w">writes</b> and <b class="r">reads</b>. Click a step of a job: the states it waits for. Click a line on the board: who uses it. Wheel: zoom. Drag: move. Double-click: all of it.</p>{svg}
<script>{{const v=document.querySelector('svg'),W={w},H={h};let k,x,y,moved=0,pinch=0;const at=new Map(),put=()=>v.style.transform=`translate(${{x}}px,${{y}}px) scale(${{k}})`,fit=()=>{{k=Math.min(innerWidth/W,(innerHeight-50)/H)*.98;x=(innerWidth-W*k)/2;y=(innerHeight-50-H*k)/2;put()}},zoom=(f,cx,cy)=>{{const n=Math.min(4,Math.max(.02,k*f));x=cx-(cx-x)*n/k;y=cy-(cy-y)*n/k;k=n;put()}};
fit();addEventListener('resize',fit);addEventListener('dblclick',()=>{{light(null);fit()}});addEventListener('wheel',e=>{{e.preventDefault();zoom(Math.exp(-e.deltaY*.0015),e.clientX,e.clientY)}},{{passive:false}});
const SLOT='{PLUG}',of=g=>g.dataset.m??g.dataset.n[0],all=s=>[...v.querySelectorAll(s)];
const show=(ms,rows)=>{{all('.hit,.isw,.isr,.sel').forEach(g=>g.classList.remove('hit','isw','isr','sel'));v.classList.toggle('on',!!ms);if(!ms)return;const m=new Set(ms),job=[...SLOT].some(k=>m.has(k));all('.cluster,.node,.edge,.wire').forEach(g=>{{const k=of(g);if(m.has(k)||(job&&(k==='W'||k==='Q'&&!g.matches('.node,.edge'))))g.classList.add('hit')}});rows.forEach(([g,w,r])=>{{g.classList.add('hit');if(w)g.classList.add('isw');if(r)g.classList.add('isr')}})}};
const TIED={json.dumps(TIED)};const light=t=>{{const e=t?.closest('.entry'),b=t?.closest('.cluster,.node');if(e)return show([...e.dataset.w,...e.dataset.r],[[e,0,0]]);if(!b)return show(null);const tie=b.dataset.n&&TIED[b.dataset.n];if(tie){{const own=b.dataset.n[0],ms=[own,...tie[1],...tie[0].map(n=>n[0])];show([...new Set(ms)],all('.entry').map(g=>[g,g.dataset.w.includes(own)&&g.dataset.r.length===1&&tie[1].includes(g.dataset.r),g.dataset.r.includes(own)&&tie[0].some(n=>g.dataset.w===n[0])]).filter(x=>x[1]||x[2]));b.classList.add('sel');tie[0].forEach(n=>all('.node').filter(g=>g.dataset.n===n).forEach(g=>g.classList.add('sel')));return}}const k=of(b)==='W'?'Q':of(b);show([k],all('.entry').map(g=>[g,g.dataset.w.includes(k),g.dataset.r.includes(k)]).filter(x=>x[1]||x[2]))}};
const gap=()=>{{const [a,b]=[...at.values()];return Math.hypot(a[0]-b[0],a[1]-b[1])}};
addEventListener('pointerdown',e=>{{at.set(e.pointerId,[e.clientX,e.clientY]);moved=0;pinch=at.size===2?gap():0}});
addEventListener('pointermove',e=>{{const p=at.get(e.pointerId);if(!p)return;const dx=e.clientX-p[0],dy=e.clientY-p[1];moved+=Math.abs(dx)+Math.abs(dy);at.set(e.pointerId,[e.clientX,e.clientY]);if(at.size===2){{const g=gap(),[a,b]=[...at.values()];zoom(g/pinch,(a[0]+b[0])/2,(a[1]+b[1])/2);pinch=g}}else{{x+=dx;y+=dy;put()}}}});
for(const t of ['pointerup','pointercancel'])addEventListener(t,e=>at.delete(e.pointerId));addEventListener('click',e=>{{if(moved<6)light(e.target)}})}}</script></body></html>''')
print(len(MACHINES), states, n, len(at), f'{w:.0f} x {h:.0f} pt')
