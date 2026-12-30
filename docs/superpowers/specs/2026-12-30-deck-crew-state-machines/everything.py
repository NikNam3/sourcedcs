"""Every machine of the deck crew, state and change in one diagram, with the links between them and to the carrier's own machines. Writes everything.html.
nix shell nixpkgs#graphviz -c python3 -B everything.py · like ../2026-12-26-carrier-state-machines/everything.py; that one has the carrier alone."""
import html, importlib.util, json, re, subprocess, sys, textwrap
from pathlib import Path
HERE = Path(__file__).resolve().parent; OLD = HERE.parent / '2026-12-26-carrier-state-machines'
def load(folder, name):
    sys.path.insert(0, str(folder)); spec = importlib.util.spec_from_file_location(name, folder / 'machines.py'); mod = importlib.util.module_from_spec(spec); spec.loader.exec_module(mod); sys.path.pop(0); return mod
MACHINES = load(HERE, 'crew').MACHINES; SHIP = [m for m in load(OLD, 'ship').MACHINES if m['id'] in 'BEDY']
# the carrier's rows name rows of the carrier's page, whose letters mean other machines there: these ties are written out
TIES = [('BTOWING', 'JWANTED', 'J2'), ('JRIDING', 'EGOING DOWN', 'J9'), ('EAT HANGAR', 'JIN HANGAR', 'J10'), ('EAT DECK', 'JCHAINED', 'J12'), ('JIN HANGAR', 'EGOING UP', 'J11'), ('YLAUNCHING', 'QOPEN', 'Q1'), ('DFOUL', 'QOPEN', 'Q1'), ('RWATCHING', 'DREADY', 'R1'), ('RJET IN THE WIRES', 'DFOUL', 'R2')]
COLOR = dict(zip('MPQKHJATULGSRBEDY', ['#1f6feb', '#8250df', '#c2410c', '#0a7ea4', '#a16207', '#15803d', '#0f766e', '#b91c1c', '#be185d', '#4338ca', '#7e22ce', '#92400e', '#3b8c6e', '#59636e', '#59636e', '#59636e', '#59636e']))
WHO = {'P': 'bold', 'S': 'dashed', 'A': 'dotted'}
q = lambda s: '"' + s.replace('"', "'") + '"'
wrap = lambda s, n=24: '\\n'.join(textwrap.wrap(html.unescape(re.sub(r'<.*?>', '', s)).replace('"', "'"), n))
home = {}
for m in MACHINES:
    for s in m['states']: home.setdefault(s, []).append(m['id'])
names = sorted((s for s in home if len(home[s]) == 1), key=len, reverse=True)
def named(text, own):
    out = set()
    for s in names:
        if re.search(rf'(?<![A-Z]){re.escape(s)}(?![A-Z])', text): text = text.replace(s, ''); out |= {s} if home[s][0] != own else set()
    return sorted(out)
GRAPH = 'digraph{rankdir=LR;compound=true;nodesep=.3;ranksep=1;fontname="Arial";node[shape=box,style="rounded,filled",fillcolor=white,fontname="Arial",fontsize=15];edge[fontname="Arial",fontsize=9,arrowsize=.7];'
PLUG = 'TULGSR' # these stand inside the Job, in the place of its state WORKING
drawn, links, to = {}, set(TIES), {r[0]: r[2] for m in MACHINES for r in m['rows']}
for m in MACHINES + SHIP:
    i, c, isShip = m['id'], COLOR[m['id']], m in SHIP
    o = [GRAPH]; o.append(f'subgraph cluster_{i}{{label={q(("Carrier: " if isShip else i + "  ") + m["name"])};fontsize=34;fontcolor="{c}";color="{c}";penwidth=3;style="rounded,filled{",dashed" if isShip else ""}";fillcolor="{c}12";node[color="{c}"];edge[color="{c}",fontcolor="{c}"];')
    o += [f'{q(i + s)}[label={q(s)}{",peripheries=2" if s in m["end"] else ""}];' for s in m['states']]
    o.append(f'{q(i + "_")}[shape=circle,label="",width=.2,fillcolor="{c}"];')
    if all(r[1] for r in m['rows']) and m['start']: o.append(f'{q(i + "_")}->{q(i + m["start"])}[style=dashed];')
    for r in m['rows']:
        o.append(f'{q(i + (r[1] or "_"))}->{q(i + r[2])}[style={WHO[r[3]]},label="{"" if isShip else r[0] + ": "}{wrap(r[4])}"];')
        if isShip: continue
        before, after = r[4] + ' ' + r[5], r[6]
        links |= {(home[s][0] + s, i + r[2], r[0]) for s in named(before, i)} | {(i + r[2], home[s][0] + s, r[0]) for s in named(after, i)}
        links |= {(n[0] + to[n], i + r[2], r[0]) for n in re.findall(r'\b([A-Z]\d+)\b', before) if n in to and n[0] != i} | {(i + r[2], n[0] + to[n], r[0]) for n in re.findall(r'\b([A-Z]\d+)\b', after) if n in to and n[0] != i}
    drawn[i] = '\n'.join(o) + '}}'
inside = '\n'.join(drawn.pop(k)[len(GRAPH):-1].replace('fontsize=34', 'fontsize=26', 1) for k in PLUG); job = next(m for m in MACHINES if m['id'] == 'Q'); first = {m['id']: m['start'] for m in MACHINES}
qs = drawn['Q'][:-2].split('\n'); keep = [l for l in qs if '"QWORKING"' not in l]; c = COLOR['Q']
slot = f'subgraph cluster_W{{label="WORKING   one of these six machines stands here, by the kind of job";labeljust=l;fontsize=26;fontcolor="{c}";color="{c}";penwidth=4;style="rounded,dashed,filled";fillcolor="#fffaf3";margin=22;{inside}}}'
row = {r[0]: r for r in job['rows']}; mid = 'L'
def tied(n, a, b, more): r = row[n]; return f'{a}->{b}[id="Q{r[1]}->Q{r[2]}",penwidth=3,arrowsize=1.2,fontsize=12,style={WHO[r[3]]},label="{n}: {wrap(r[4])}"{more}];'
ends = [tied('Q4', '"QREADY"', q(mid + '_'), ',lhead=cluster_W'), tied('Q7', q(mid + 'TAKING BACK'), '"QDONE"', ',ltail=cluster_W'), tied('Q5', q('SLAUNCHED'), '"QPAUSED"', ',ltail=cluster_W'), tied('Q6', '"QPAUSED"', q('RCLEARING'), ',lhead=cluster_W,constraint=false'), tied('Q10', q('TSECURING'), '"QBROKEN OFF"', ',ltail=cluster_W')]
ends += [f'"QREADY"->{q(k + "_")}[style=invis];' for k in PLUG if k != mid]
body = '\n'.join(keep); drawn['Q'] = (body + slot + '\n'.join(ends) + '}}')
# READY in the recovery watch's rows is the landing area's; what stands inside WORKING needs no line to it
links = {('DREADY' if a == 'QREADY' and b[0] == 'R' else a, 'DREADY' if b == 'QREADY' and a[0] == 'R' else b, n) for a, b, n in links}
links = {l for l in links if not ('QWORKING' in l[:2] and (l[0][0] in PLUG or l[1][0] in PLUG))}
known = {m['id'] + s for m in MACHINES + SHIP for s in m['states']}; assert all(a in known and b in known for a, b, _ in links), [l for l in links if l[0] not in known or l[1] not in known]

# each machine is laid out by Graphviz on its own, then they stand in columns and the links are drawn over them
COLUMNS = [['Q', 'BY', 'DE'], ['P', 'M', 'K', 'H', 'J', 'A']]; GAP, SIDE = 45, 330
run = lambda text, form: subprocess.run(['dot', '-T' + form], input=text, capture_output=True, text=True, check=True).stdout
svgs, size, box = {}, {}, {}
for i, text in drawn.items():
    raw = run(text, 'svg'); size[i] = tuple(map(float, re.search(r'width="([\d.]+)pt" height="([\d.]+)pt"', raw).groups()))
    raw = re.sub(r'<g id="([^"]*)" class="(node|edge)[^"]*">\s*<title>(.*?)</title>', lambda g: f'<g class="{g[2]}" data-n="{g[1] if "gt;" in g[1] else g[3]}">', raw[raw.index('<g id="graph'):raw.rindex('</svg>')], flags=re.S); raw = re.sub(r'<title>.*?</title>', '', raw, flags=re.S)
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
    x += wide + SIDE
w = x - SIDE; assert set(at) == set(drawn)
for b in box.values(): b[1] += at[b[0]][0]; b[2] += at[b[0]][1]
def line(a, b, k):
    _, ax, ay, aw, ah = box[a]; _, bx, by, bw, bh = box[b]; far = (k % 5 - 2) * 5; ay += far; by += far
    if abs(bx - ax) > 500: # side to side
        d = 1 if bx > ax else -1; p, r, pull = (ax + d * aw, ay), (bx - d * bw, by), max(120, abs(bx - ax) * .4) * d; c1, c2 = (p[0] + pull, p[1]), (r[0] - pull, r[1]); tip = (-d * 9, 4, -d * 9, -4)
    else: # up or down, bowed out so that it does not run over what is between
        d = 1 if by > ay else -1; ay -= far; by -= far; ax += far; bx += far; p, r = (ax, ay + d * ah), (bx, by - d * bh); bow = 90 + 14 * (k % 7); c1, c2 = (p[0] + bow, p[1] + d * 90), (r[0] + bow, r[1] - d * 90); tip = (4, -d * 9, -4, -d * 9)
    mid = [(p[j] + 3 * c1[j] + 3 * c2[j] + r[j]) / 8 for j in (0, 1)]
    return f'M{p[0]:.0f},{p[1]:.0f}C{c1[0]:.0f},{c1[1]:.0f} {c2[0]:.0f},{c2[1]:.0f} {r[0]:.0f},{r[1]:.0f}', f'{r[0]:.0f},{r[1]:.0f} {r[0] + tip[0]:.0f},{r[1] + tip[1]:.0f} {r[0] + tip[2]:.0f},{r[1] + tip[3]:.0f}', mid
ties = {}
for a, b, n in sorted(links): ties.setdefault((a, b), []).append(n) # one line for each pair of states, with all its numbers
over = ''
for k, ((a, b), ns) in enumerate(ties.items()):
    path, head, mid = line(a, b, k); over += f'<g class="edge link" data-n="{a}-&gt;{b}"><path d="{path}"/><polygon points="{head}"/><text x="{mid[0]:.0f}" y="{mid[1]:.0f}">{", ".join(ns)}</text></g>'
svg = f'<svg viewBox="0 0 {w:.0f} {h:.0f}">' + ''.join(f'<g transform="translate({at[i][0]:.1f} {at[i][1]:.1f})">{svgs[i]}</g>' for i in drawn) + over + '</svg>'
n, states = sum(len(m['rows']) for m in MACHINES), sum(len(m['states']) for m in MACHINES)
(HERE / 'everything.html').write_text(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deck crew: everything in one diagram</title>
<meta name="claude:search" content="One large diagram of all state machines of an aircraft carrier's deck crew: every state, every change and every link between machines, to zoom, drag and click. A state chart, wiring diagram.">
<style>:root{{color-scheme:light}}body{{margin:0;height:100vh;overflow:hidden;background:#fff;color:#1b2329;font:14px Arial,sans-serif;touch-action:none}}svg{{position:absolute;left:0;top:0;transform-origin:0 0;width:{w}px;height:{h}px;cursor:grab;user-select:none}}.node{{cursor:pointer}}.link path{{fill:none;stroke:#8a939b;stroke-width:1.4;opacity:.5}}.link polygon{{fill:#8a939b}}.link text{{font-size:10px;fill:#666;text-anchor:middle;stroke:#fff;stroke-width:3px;paint-order:stroke}}.link{{pointer-events:none}}.on .node,.on .edge{{opacity:.1}}.on .hit{{opacity:1}}.on .link.hit path{{stroke:#111;stroke-width:2.6;opacity:1}}.on .link.hit polygon{{fill:#111;stroke:#111}}.on .link.hit text{{fill:#111;font-weight:700;font-size:16px}}p{{position:fixed;left:12px;bottom:8px;margin:0 12px 0 0;padding:6px 10px;background:#fffd;border:1px solid #bbb;z-index:1}}</style></head><body>
<p>{len(MACHINES)} machines, six of them in the place of WORKING, {states} states, {n} changes, {len(ties)} links. Wheel: zoom. Drag: move. Click a state: what it is tied to. Double-click: all of it. Thick: a person, dashed: the system, dotted: the pilot, grey: between machines.</p>{svg}
<script>{{const v=document.querySelector('svg'),W={w},H={h};let k,x,y,moved=0,pinch=0;const at=new Map(),put=()=>v.style.transform=`translate(${{x}}px,${{y}}px) scale(${{k}})`,fit=()=>{{k=Math.min(innerWidth/W,(innerHeight-50)/H)*.98;x=(innerWidth-W*k)/2;y=(innerHeight-50-H*k)/2;put()}},zoom=(f,cx,cy)=>{{const n=Math.min(4,Math.max(.02,k*f));x=cx-(cx-x)*n/k;y=cy-(cy-y)*n/k;k=n;put()}};
fit();addEventListener('resize',fit);addEventListener('dblclick',()=>{{light(null);fit()}});addEventListener('wheel',e=>{{e.preventDefault();zoom(Math.exp(-e.deltaY*.0015),e.clientX,e.clientY)}},{{passive:false}});
const light=n=>{{v.querySelectorAll('.hit').forEach(g=>g.classList.remove('hit'));v.classList.toggle('on',!!n);if(!n)return;const near=new Set([n]);v.querySelectorAll('.edge').forEach(g=>{{const [a,b]=g.dataset.n.split('->');if(a===n||b===n){{g.classList.add('hit');near.add(a);near.add(b)}}}});v.querySelectorAll('.node').forEach(g=>near.has(g.dataset.n)&&g.classList.add('hit'))}};
const gap=()=>{{const [a,b]=[...at.values()];return Math.hypot(a[0]-b[0],a[1]-b[1])}};
addEventListener('pointerdown',e=>{{at.set(e.pointerId,[e.clientX,e.clientY]);moved=0;pinch=at.size===2?gap():0}});
addEventListener('pointermove',e=>{{const p=at.get(e.pointerId);if(!p)return;const dx=e.clientX-p[0],dy=e.clientY-p[1];moved+=Math.abs(dx)+Math.abs(dy);at.set(e.pointerId,[e.clientX,e.clientY]);if(at.size===2){{const g=gap(),[a,b]=[...at.values()];zoom(g/pinch,(a[0]+b[0])/2,(a[1]+b[1])/2);pinch=g}}else{{x+=dx;y+=dy;put()}}}});
for(const t of ['pointerup','pointercancel'])addEventListener(t,e=>at.delete(e.pointerId));addEventListener('click',e=>{{if(moved<6)light(e.target.closest?.('.node')?.dataset.n??null)}})}}</script></body></html>''')
print(len(MACHINES), states, n, len(ties), f'{w:.0f} x {h:.0f} pt')
