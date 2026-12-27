"""For fun: every machine, state and transition in one diagram, with the links between machines. Writes everything.html.
nix shell nixpkgs#graphviz -c python3 everything.py
The links are read from the texts: a transition that names another machine's state is tied to it."""
import html, re, subprocess, textwrap
from pathlib import Path
from machines import EVENTS, MACHINES
COLOR = dict(zip('WHCSFDKLORGTAVJBPXENUY', ['#1f6feb', '#8250df', '#0a7ea4', '#3b8c6e', '#6b8e23', '#c2410c', '#a16207', '#be185d', '#0f766e', '#b91c1c', '#4338ca', '#7c2d12', '#15803d', '#475569', '#92400e', '#9f1239', '#1e7490', '#5b21b6', '#4d7c0f', '#7e22ce', '#0369a1', '#ea580c']))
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
        if re.search(rf'(?<![A-Z]){re.escape(s)}(?![A-Z])', text):
            text = text.replace(s, ''); out |= {s} if home[s][0] != own else set()
    return sorted(out)
o = ['digraph{rankdir=LR;compound=true;nodesep=.3;ranksep=1;fontname="Arial";node[shape=box,style="rounded,filled",fillcolor=white,fontname="Arial",fontsize=15];edge[fontname="Arial",fontsize=9,arrowsize=.7];']
links, to = set(), {r[0]: r[2] for m in MACHINES for r in m['rows']} | {a: b for a, b, *_ in EVENTS}
for m in MACHINES:
    i, c = m['id'], COLOR[m['id']]
    o.append(f'subgraph cluster_{i}{{label={q(i + "  " + m["name"])};fontsize=34;fontcolor="{c}";color="{c}";penwidth=3;style="rounded,filled";fillcolor="{c}12";node[color="{c}"];edge[color="{c}",fontcolor="{c}"];')
    o += [f'{q(i + s)}[label={q(s)}{",peripheries=2" if s in m["end"] else ""}];' for s in m['states']]
    o.append(f'{q(i + "_")}[shape=circle,label="",width=.2,fillcolor="{c}"];')
    if all(r[1] for r in m['rows']) and m['start']: o.append(f'{q(i + "_")}->{q(i + m["start"])}[style=dashed];')
    for r in m['rows']:
        o.append(f'{q(i + (r[1] or "_"))}->{q(i + r[2])}[style={WHO[r[3]]},label={q(r[0] + ": ") [:-1]}{wrap(r[4])}"];')
        for s in named(r[4] + ' ' + r[5], i): links.add((home[s][0] + s, i + r[2], r[0]))
        for s in named(r[6], i): links.add((i + r[2], home[s][0] + s, r[0]))
        for n in re.findall(r'\b([A-Z]\d+)\b', r[4] + ' ' + r[5]): links |= {(n[0] + to[n], i + r[2], r[0])} if n in to and n[0] != i else set()
        for n in re.findall(r'\b([A-Z]\d+)\b', r[6]): links |= {(i + r[2], n[0] + to[n], r[0])} if n in to and n[0] != i else set()
    o.append('}')
c = COLOR['A']; o.append(f'subgraph cluster_A{{label="A  What DCS reports";fontsize=34;fontcolor="{c}";color="{c}";penwidth=3;style="rounded,filled";fillcolor="{c}12";node[color="{c}",shape=cds];' + ''.join(f'{q("A" + b)}[label={q(a + " " + b)}];' for a, b, *_ in EVENTS) + '}')
for m in MACHINES:
    if m['id'] == 'K': continue
    for r in m['rows']: # the Case a row names, "Case II, III" both
        for x in re.findall(r'Case (I+(?:, I+)*)', ' '.join(r[4:7])): links |= {('KCASE ' + n, m['id'] + r[2], r[0]) for n in x.split(', ')}
o += [f'{q(a)}->{q(b)}[color="#99999999",fontcolor="#777777",xlabel={q(n)},constraint=false,penwidth=1.6];' for a, b, n in sorted(links)]
svg = subprocess.run(['dot', '-Tsvg'], input='\n'.join(o) + '}', capture_output=True, text=True, check=True).stdout
svg = re.sub(r'<title>.*?</title>', '', svg[svg.index('<svg'):], flags=re.S); w, h = map(float, re.search(r'width="([\d.]+)pt" height="([\d.]+)pt"', svg).groups())
svg = re.sub(r'width="[\d.]+pt" height="[\d.]+pt"', '', svg, count=1); n = sum(len(m['rows']) for m in MACHINES); states = sum(len(m['states']) for m in MACHINES)
(Path(__file__).parent / 'everything.html').write_text(f'''<!doctype html><html lang="en"><meta charset="utf-8"><title>Everything in one diagram</title><style>body{{margin:0;height:100vh;overflow:hidden;background:#fff;font:14px Arial,sans-serif}}svg{{position:absolute;left:0;top:0;transform-origin:0 0;width:{w}px;height:{h}px;cursor:grab;user-select:none}}p{{position:fixed;left:12px;bottom:8px;margin:0;padding:6px 10px;background:#fffd;border:1px solid #bbb;z-index:1}}</style>
<p>{len(MACHINES)} machines, {states} states, {n} transitions, {len(links)} links between machines. Wheel: zoom. Drag: move. Double-click: all of it. Thick: a person, dashed: the system, dotted: the pilot, grey: between machines.</p>{svg}
<script>const v=document.querySelector('svg'),W={w},H={h};let k,x,y,d;const put=()=>v.style.transform=`translate(${{x}}px,${{y}}px) scale(${{k}})`,fit=()=>{{k=Math.min(innerWidth/W,innerHeight/H)*.98;x=(innerWidth-W*k)/2;y=(innerHeight-H*k)/2;put()}};fit();addEventListener('resize',fit);addEventListener('dblclick',fit);
addEventListener('wheel',e=>{{e.preventDefault();const f=Math.exp(-e.deltaY*.0015),n=Math.min(4,Math.max(.02,k*f));x=e.clientX-(e.clientX-x)*n/k;y=e.clientY-(e.clientY-y)*n/k;k=n;put()}},{{passive:false}});
addEventListener('pointerdown',e=>{{d=[e.clientX-x,e.clientY-y];e.preventDefault()}});addEventListener('pointermove',e=>{{if(d){{x=e.clientX-d[0];y=e.clientY-d[1];put()}}}});addEventListener('pointerup',()=>d=null)</script></html>''')
print(len(MACHINES), states, n, len(links), f'{w:.0f} x {h:.0f} pt, {w / 72 * 2.54:.0f} x {h / 72 * 2.54:.0f} cm')
