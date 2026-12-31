"""Every machine of the deck crew with its states and changes, the flows of the jobs, and the board in the middle: all are tied to the board and to nothing else. Writes everything.html.
nix shell nixpkgs#graphviz -c python3 -B everything.py · the carrier alone is ../2026-12-26-carrier-state-machines/everything.html"""
import html, importlib.util, json, re, subprocess, sys, textwrap
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
HERE = Path(__file__).resolve().parent; OLD = HERE.parent / '2026-12-26-carrier-state-machines'
sys.path.insert(0, str(HERE))
from board import BOARD, PARTS, between, check, named as spelled
def load(folder, name):
    sys.path.insert(0, str(folder)); spec = importlib.util.spec_from_file_location(name, folder / 'machines.py'); mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); sys.path.pop(0); return mod
CREW = load(HERE, 'crew'); MACHINES = CREW.MACHINES; SHIP = [m for m in load(OLD, 'ship').MACHINES if m['id'] in 'EDY']
check(MACHINES); assert all(between(*x) for x in ('BJ', 'JE', 'EJ', 'YQ', 'DQ', 'QD')), 'the carrier'
COLOR = dict(zip('MPQKHCOWJAIFZBXEDY', ['#1f6feb', '#8250df', '#c2410c', '#0a7ea4', '#a16207', '#92400e', '#be185d', '#4d7c0f', '#15803d', '#0f766e', '#7e22ce', '#6b7280', '#b45309', '#7b3fa0', '#b45309'] + ['#59636e'] * 3)); WHO = {'P': 'bold', 'S': 'dashed', 'A': 'dotted'}
q = lambda s: '"' + s.replace('"', "'") + '"'
wrap = lambda s, n=24: '\\n'.join(textwrap.wrap(html.unescape(re.sub(r'<.*?>', '', s)).replace('"', "'"), n))
PLAIN = lambda t: re.sub(r'\s*\((?:[A-Z]\d+(?:, )?)+\)', '', t) # the numbers of other machines' rows are on the detailed page

# each machine is laid out by Graphviz on its own; they stand left and right of the board
def source(m):
    i, c, isShip = m['id'], COLOR[m['id']], m in SHIP
    o = [f'digraph{{rankdir=LR;nodesep=.3;ranksep=1;node[shape=box,style="rounded,filled",fillcolor=white,fontname="Arial",fontsize=15,color="{c}"];edge[fontname="Arial",fontsize=9,arrowsize=.7,color="{c}",fontcolor="{c}"];subgraph cluster_{i}{{label={q(("Carrier: " if isShip else i + "  ") + m["name"])};fontname="Arial";fontsize=34;fontcolor="{c}";color="{c}";penwidth=3;style="rounded,filled{",dashed" if isShip else ""}";fillcolor="{c}12";']
    o += [f'{q(i + s)}[label={q(s)}{",peripheries=2" if s in m["end"] else ""}];' for s in m['states']] + [f'{q(i + "_")}[shape=circle,label="",width=.2,fillcolor="{c}"];']
    if all(r[1] for r in m['rows']) and m['start']: o.append(f'{q(i + "_")}->{q(i + m["start"])}[style=dashed];')
    if any(r[1] == 'any state' for r in m['rows']): o.append(f'{q(i + "any state")}[label="any state",style="rounded,dashed"];')
    pairs = {}
    for r in m['rows']: pairs.setdefault((r[1], r[2], r[3]), []).append(r)
    for (a, b, w), rows in pairs.items():
        label = '\\n'.join(('' if isShip else r[0] + ': ') + wrap(PLAIN(r[4])) for r in rows); back = a in m['states'] and m['states'].index(b) < m['states'].index(a)
        o.append(f'{q(i + (a or "_"))}->{q(i + b)}[style={WHO[w]},label="{label}"{",constraint=false" if back else ""}];')
    if i == 'J': o.append(re.search(r'subgraph cluster_C.*', source(next(x for x in MACHINES if x['id'] == 'C')), re.S).group(0)[:-1].replace('fontsize=34', 'fontsize=24').replace('label="C  Chocks"', 'label="C  its chocks"').replace('subgraph cluster_C{', 'subgraph cluster_C{node[color="' + COLOR['C'] + '"];edge[color="' + COLOR['C'] + '",fontcolor="' + COLOR['C'] + '"];'))
    return '\n'.join(o) + '}}'
run = lambda text, form: subprocess.run(['dot', '-T' + form], input=text, capture_output=True, text=True, check=True).stdout
def drawing(m):
    raw = run(source(m), 'svg'); size = tuple(map(float, re.search(r'width="([\d.]+)pt" height="([\d.]+)pt"', raw).groups())); raw = raw[raw.index('<g id="graph'):raw.rindex('</svg>')]
    raw = re.sub(r'<g id="[^"]*" class="(node|edge)[^"]*">\s*<title>(.*?)</title>', r'<g class="\1" data-n="\2">', raw, flags=re.S); raw = re.sub(r'<g id="[^"]*" class="cluster">\s*<title>cluster_(.)</title>', r'<g class="cluster" data-m="\1">', raw)
    return re.sub(r'<polygon fill="white" stroke="none"[^>]*/>', '', re.sub(r'<title>.*?</title>', '', raw, flags=re.S), count=1), size
with ThreadPoolExecutor(6) as pool: drawn = dict(zip([m['id'] for m in MACHINES + SHIP], pool.map(drawing, MACHINES + SHIP))); del drawn['C'] # it is in the cold jet's box
svgs, size = {i: d[0] for i, d in drawn.items()}, {i: d[1] for i, d in drawn.items()}
text = lambda x, y, s, t, more='': f'<text x="{x:.0f}" y="{y:.0f}" font-size="{s}"{more}>{html.escape(t, quote=False)}</text>'

# the flows of the jobs, side by side in one frame; a step carries what it looks at and whom it gives a task
import flows as FL
FL.check({m['id']: m['states'] for m in MACHINES + SHIP}, {**{m['id']: re.split(r'[,:] ', m.get('values', '') or '') for m in MACHINES + SHIP}, 'Y': ['jet of its crew']})
NAMED = {m['id']: m['name'] for m in MACHINES + SHIP}
def flowSource(f):
    no, c = FL.numbered(f), COLOR['Q']; o = [f'digraph{{rankdir=TB;nodesep=.3;ranksep=.35;node[fontname="Arial",fontsize=14,style="filled,rounded",color="{c}",fillcolor=white];edge[fontname="Arial",fontsize=14,color="{c}",fontcolor="{c}",arrowsize=.8];"_"[shape=circle,label="",width=.2,fillcolor="{c}"];"_"->"{f["start"]}";']
    for k, v in f['nodes'].items():
        title = {'ask': no[k], 'end': 'END', 'call': f'{no[k]}  flow'}.get(v[0], f'{no[k]}  {FL.who(v)}'); body = '' if v[0] == 'end' else '\\n' + wrap(FL.words(v), 22)
        shape = {'ask': 'shape=diamond,style=filled,fillcolor="#fff3bf",margin="0,0"', 'wait': 'shape=hexagon,style=filled,fillcolor="#e6f4ea",margin="0,0"', 'end': 'shape=box,fillcolor="#eeeeee"', 'call': 'shape=box,peripheries=2,fillcolor="#e5dbff"'}.get(v[0], 'shape=box')
        o.append(f'"{k}"[label="{title}{body}",{shape}];'); o += [f'"{k}"->"{n}"[label="{a}"];' for a, n in FL.arrows(v)]
    return '\n'.join(o) + '}'
def flowDrawing(f):
    raw = run(flowSource(f), 'svg'); wide, tall = map(float, re.search(r'width="([\d.]+)pt" height="([\d.]+)pt"', raw).groups()); raw = raw[raw.index('<g id="graph'):raw.rindex('</svg>')]
    def step(m):
        v = f['nodes'].get(m.group(1)); s = v and FL.seen(v); by = v and FL.actor(v)
        return f'<g class="line" data-s="{(s[0] + s[1]) if s and s[0] != "claim" else ""}" data-w="{s[0] if s else ""}" data-t="{by or ""}" data-f="{f["id"]}" data-c="{v[1] if v[0] == "call" else ""}">' if v else '<g class="line start" data-s="" data-w="" data-t="">'
    raw = re.sub(r'<g id="[^"]*" class="node">\s*<title>(.*?)</title>', step, raw, flags=re.S); raw = re.sub(r'<g id="[^"]*" class="edge">', '<g class="arrow">', raw)
    return re.sub(r'<polygon fill="white" stroke="none"[^>]*/>', '', re.sub(r'<title>.*?</title>', '', raw, flags=re.S), count=1), (wide, tall)
with ThreadPoolExecutor(6) as pool: flowed = dict(zip([f['id'] for f in FL.FLOWS], pool.map(flowDrawing, FL.FLOWS)))
def frame():
    names, out, x, low = {f['id']: f['name'] for f in FL.FLOWS}, '', 30, 0
    for column in (['T'], ['SAFE', 'PUT', 'AWAY'], ['BAR', 'HOT'], ['U', 'HOSE'], ['L', 'V'], ['N'], ['G'], ['S'], ['R'], ['ELEV', 'WATCH', 'CRASH', 'FOD'], ['BREAK', 'TALK', 'BYTUG', 'VIEW'], ['LOOK', 'CHAINS', 'FETCH']):
        wide, y = max(max(flowed[i][1][0] for i in column), 330), 84
        for i in column:
            d, (fw, fh) = flowed[i]; out += f'<rect x="{x}" y="{y:.0f}" width="{wide + 30:.0f}" height="{fh + 72:.0f}" rx="14" fill="#fff" stroke="{COLOR["Q"]}" stroke-width="2.5"/>' + text(x + 18, y + 42, 32, names[i] + (' *' if i in FL.PLANNED else ''), f' font-weight="700" fill="{COLOR["Q"]}"') + f'<g transform="translate({x + 15 + (wide - fw) / 2:.1f} {y + 60:.1f})">{d}</g>'; y += fh + 72 + 22
        low = max(low, y); x += wide + 30 + 22
    return f'<g class="cluster" data-m="L"><rect x="0" y="0" width="{x + 8:.0f}" height="{low + 8:.0f}" rx="18" fill="{COLOR["Q"]}0d" stroke="{COLOR["Q"]}" stroke-width="4" stroke-dasharray="14 8"/>' + text(30, 54, 38, 'What a job does while it is WORKING: the flow of its kind, which may call a small one (* agreed, not in the code yet)', f' font-weight="700" fill="{COLOR["Q"]}"') + '</g>' + out, (x + 8, low + 8)
svgs['L'], size['L'] = frame(); COLOR['L'] = COLOR['Q']

LEFT, RIGHT = ['BX', 'Q', 'L', 'YF', 'DE'], ['P', 'M', 'K', 'H', 'O', 'W', 'J', 'A', 'Z', 'I']; GAP, SIDE, WIDE = 45, 230, 1420 # WIDE: the board
rowh = lambda r: max(size[i][1] for i in r); rowwide = lambda r: sum(size[i][0] for i in r) + 90 * (len(r) - 1)
heights = [sum(map(rowh, c)) + GAP * (len(c) - 1) for c in (LEFT, RIGHT)]; h, x, at = max(heights), 0, {}
SCALE = min(1.7, h / heights[0]) if heights[0] < h else 1 # the left side may be drawn larger
for c, tall in zip((LEFT, RIGHT), heights):
    f = SCALE if c is LEFT else 1; y, more, wide = 0, (h - tall * f) / max(1, len(c) - 1), max(map(rowwide, c)) * f
    for r in c:
        left = x + (wide - rowwide(r) * f) / 2
        for i in r: at[i] = (left, y, f); left += (size[i][0] + 90) * f
        y += (rowh(r) + GAP) * f + more
    x += wide + 2 * SIDE + WIDE
w = x - 2 * SIDE - WIDE; assert set(at) == set(svgs), set(svgs) ^ set(at)
X0 = max(map(rowwide, LEFT)) * SCALE + SIDE; X1 = X0 + WIDE; BIG = min(1.5, h / 2100)
step = (h - 150 - 100 * len(PARTS)) / len(BOARD); y, rows = 130, ''
board = f'<rect x="{X0:.0f}" y="0" width="{WIDE}" height="{h:.0f}" rx="26" fill="#fffbe9" stroke="#8a6d00" stroke-width="6"/>' + text(X0 + WIDE / 2, 82, 62, 'The deck board', ' text-anchor="middle" font-weight="700" fill="#5f4b00"')
for part, title, note in PARTS:
    board += text(X0 + 40, y + 62, 42, title, ' font-weight="700" fill="#5f4b00"') + text(X1 - 40, y + 62, 28, note, ' text-anchor="end" fill="#6b6b6b"'); y += 84
    for e in (e for e in BOARD if e[1] == part):
        rows += f'<g class="entry" data-w="{e[3]}" data-r="{e[4]}" data-p="{e[1]}"><rect x="{X0 + 30:.0f}" y="{y:.0f}" width="{WIDE - 60}" height="{step - 10:.0f}" rx="10" fill="#fff" stroke="#c9b458" stroke-width="2"/>' + text(X0 + 52, y + step * .4, 34, e[2], ' font-weight="700"') + text(X0 + 52, y + step * .76, 23, f'written by: {spelled(MACHINES, e[3])}', ' fill="#a23b00"') + text(X0 + WIDE * .31, y + step * .76, 21, f'read by: {spelled(MACHINES, e[4])}', ' fill="#0b4f8a"') + '</g>'; y += step
    y += 16
wires = ''
for c in (LEFT, RIGHT):
    for r in c:
        for no, i in enumerate(r):
            if i == 'L': continue # part of the job
            x0, y0, f = at[i]; wi, he = size[i][0] * f, size[i][1] * f; isLeft = c is LEFT; edge = X0 if isLeft else X1
            path = f'M{x0 + wi if isLeft else x0:.0f},{y0 + he / 2:.0f}H{edge + (-16 if isLeft else 16):.0f}' if no == len(r) - 1 or not isLeft else f'M{x0 + wi / 2:.0f},{y0 + he:.0f}V{y0 + rowh(r) * f + 14 + 16 * no:.0f}H{edge - 16:.0f}'
            wires += f'<path class="wire" data-m="{i}" d="{path}" stroke="{COLOR[i]}" marker-start="url(#a)" marker-end="url(#a)"/>'
qx, qy, f = at['Q']; mid = qx + size['Q'][0] * f / 2; wires += f'<path class="wire" data-m="L" d="M{mid:.0f},{qy + size["Q"][1] * f:.0f}V{at["L"][1] - 12:.0f}" stroke="{COLOR["Q"]}" stroke-dasharray="16 9" marker-end="url(#a)"/>'
svg = f'<svg viewBox="0 0 {w:.0f} {h + 60:.0f}"><defs><marker id="a" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="3.4" markerHeight="3.4" orient="auto-start-reverse"><path d="M0,0L10,5L0,10z" fill="context-stroke"/></marker></defs>' + ''.join(f'<g transform="translate({a[0]:.1f} {a[1]:.1f}) scale({a[2]:.3f})">{svgs[i]}</g>' for i, a in at.items()) + wires + board + rows + '</svg>'; h += 60

n, states = sum(len(m['rows']) for m in MACHINES), sum(len(m['states']) for m in MACHINES)
SCRIPT = r'''const v=document.querySelector('svg');let k,x,y,moved=0,pinch=0;const at=new Map(),put=()=>v.style.transform=`translate(${x}px,${y}px) scale(${k})`,fit=()=>{k=Math.min(innerWidth/W,(innerHeight-50)/H)*.98;x=(innerWidth-W*k)/2;y=(innerHeight-50-H*k)/2;put()},zoom=(f,cx,cy)=>{const n=Math.min(4,Math.max(.02,k*f));x=cx-(cx-x)*n/k;y=cy-(cy-y)*n/k;k=n;put()};
fit();addEventListener('resize',fit);addEventListener('dblclick',()=>{light(null);fit()});addEventListener('wheel',e=>{e.preventDefault();zoom(Math.exp(-e.deltaY*.0015),e.clientX,e.clientY)},{passive:false});
const of=g=>g.dataset.m??g.dataset.n[0],all=s=>[...v.querySelectorAll(s)],lines=all('.line').map(g=>({g,states:g.dataset.s.split('|').filter(Boolean),tasks:[...g.dataset.t],from:[...g.dataset.w].length===1?[g.dataset.w]:[]}));
const show=(ms,rows,sel=[],isList=false)=>{all('.hit,.isw,.isr,.sel').forEach(g=>g.classList.remove('hit','isw','isr','sel'));v.classList.toggle('on',!!ms);if(!ms)return;const m=new Set(ms);if(m.has('C'))v.querySelector('.wire[data-m=J]').classList.add('hit');all('.cluster,.node,.edge,.wire').forEach(g=>{const k=of(g);if(m.has(k)||k==='L'&&m.has('Q'))g.classList.add('hit')});if(ms.length===1&&ms[0]==='Q')all('.line,.arrow').forEach(g=>g.classList.add('hit'));rows.forEach(([g,w,r])=>{g.classList.add('hit');if(w)g.classList.add('isw');if(r)g.classList.add('isr')});sel.forEach(g=>g.classList.add('hit','sel'))};
const entries=f=>all('.entry').map(g=>[g,...f(g.dataset.w,g.dataset.r,g.dataset.p)]).filter(x=>x[1]||x[2]),nodes=ids=>all('.node').filter(g=>ids.includes(g.dataset.n));
const light=t=>{const e=t?.closest('.entry'),l=t?.closest('.line'),b=t?.closest('.cluster,.node');if(e)return show([...e.dataset.w,...e.dataset.r],[[e,0,0]]);
if(l){const o=lines.find(z=>z.g===l),from=o.from;return show(['Q',...o.tasks,...from],entries((w,r,p)=>[p==='task'&&w==='Q'&&o.tasks.includes(r),p==='status'&&from.includes(w)]),[l,...nodes(o.states),...(l.dataset.c?all(`.line[data-f="${l.dataset.c}"]`):[])])}
if(!b)return show(null);const k=of(b)==='L'?'Q':of(b),users=b.dataset.n?lines.filter(o=>o.states.includes(b.dataset.n)):[];show([k,...(users.length?['Q']:[])],entries((w,r)=>[w.includes(k),r.includes(k)]),users.length?[b,...users.map(o=>o.g)]:[])};
const gap=()=>{const [a,b]=[...at.values()];return Math.hypot(a[0]-b[0],a[1]-b[1])};
addEventListener('pointerdown',e=>{at.set(e.pointerId,[e.clientX,e.clientY]);moved=0;pinch=at.size===2?gap():0});
addEventListener('pointermove',e=>{const p=at.get(e.pointerId);if(!p)return;const dx=e.clientX-p[0],dy=e.clientY-p[1];moved+=Math.abs(dx)+Math.abs(dy);at.set(e.pointerId,[e.clientX,e.clientY]);if(at.size===2){const g=gap(),[a,b]=[...at.values()];zoom(g/pinch,(a[0]+b[0])/2,(a[1]+b[1])/2);pinch=g}else{x+=dx;y+=dy;put()}});
for(const t of ['pointerup','pointercancel'])addEventListener(t,e=>at.delete(e.pointerId));addEventListener('click',e=>{if(moved<6)light(e.target)})'''
(HERE / 'everything.html').write_text(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deck crew: everything in one diagram</title>
<meta name="claude:search" content="One large diagram of all state machines of an aircraft carrier's deck crew: every state and change, the control flow graphs of the jobs, and the shared board that each machine writes and reads, to zoom, drag and click. A state chart.">
<style>:root{{color-scheme:light}}body{{margin:0;height:100vh;overflow:hidden;background:#fff;color:#1b2329;font:14px Arial,sans-serif;touch-action:none}}svg{{position:absolute;left:0;top:0;transform-origin:0 0;width:{w:.0f}px;height:{h:.0f}px;cursor:grab;user-select:none}}.cluster,.node,.entry,.line{{cursor:pointer}}.wire{{fill:none;stroke-width:9}}.on .cluster,.on .node,.on .edge,.on .wire,.on .entry,.on .line,.on .arrow{{opacity:.13}}.on .hit{{opacity:1}}.on .isw>rect{{stroke:#d9480f;stroke-width:7;fill:#fff1e8}}.on .isr>rect{{stroke:#1864ab;stroke-width:7;fill:#eaf4ff}}.on .isw.isr>rect{{stroke:#6741d9;fill:#f3f0ff}}.sel path,.sel polygon{{stroke:#d9480f;stroke-width:5;fill:#ffd8a8}}.w{{color:#c2410c}}.r{{color:#1864ab}}p{{position:fixed;left:12px;bottom:8px;margin:0 12px 0 0;padding:6px 10px;background:#fffd;border:1px solid #bbb;z-index:1}}</style></head><body>
<p>{len(MACHINES)} machines, {len(FL.FLOWS)} flows. Click a step of a flow: who does it, and the state it waits for, or the flow it calls. Click a box: what it <b class="w">writes</b> and <b class="r">reads</b>. Click an entry on the board: who uses it. Wheel: zoom. Drag: move. Double-click: all of it.</p>{svg}
<script>{{const W={w:.0f},H={h:.0f};{SCRIPT}}}</script></body></html>''')
print(len(MACHINES), states, n, f'{w:.0f} x {h:.0f} pt, left x{SCALE:.2f}')
