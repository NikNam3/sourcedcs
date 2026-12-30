"""Builds index.html from machines.py with the look and the drawing of the carrier's page (../2026-12-26-carrier-state-machines). nix shell nixpkgs#graphviz -c python3 -B build.py"""
import re, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent; OLD = HERE.parent / '2026-12-26-carrier-state-machines'
sys.path.insert(0, str(HERE))
exec((OLD / 'build.py').read_text().split('OVER = ')[0])            # dot, diagram, table, section: one copy, there
from machines import POSTS, KINDS
CSS = re.search(r'<style>.*?</style>', (OLD / 'page.html').read_text(), re.S).group(0)
OVER = 'digraph{rankdir=LR;compound=true;nodesep=.34;ranksep=.62;' + HEAD + '''
N[label="Respot, HANDLER,\\nPRIFLY, landing",class="dcs"];Q[label="Job",class="stored"];subgraph cluster_w{label="WORKING";fontname="Arial";fontsize=12;style="rounded";class="slot";margin=12;T[label="Tow",class="stored"];U[label="Fuelling",class="stored"];L[label="Arming",class="stored"];G[label="Guiding a pilot",class="stored"];S[label="Launch crew",class="stored"];R[label="Recovery watch",class="stored"];}
P[label="Crewman",class="stored"];K[label="Vehicle",class="stored"];H[label="Equipment",class="stored"];M[label="Movement",class="stored"];J[label="Cold jet",class="stored"];A[label="Player\'s jet",class="measured"];
N->Q[label=" needs doing "];Q->T[style=invis];Q->U[style=invis];Q->L[label=" one of them ",lhead=cluster_w];Q->G[style=invis];Q->S[style=invis];Q->R[style=invis];T->P[label=" posts "];U->P;L->P;G->P;S->P;R->P;T->K;L->K;U->H;P->M[label=" where to be "];K->M;K->H[label=" uses "];H->J[label=" holds it: chains may go "];K->J[label=" pulls "];G->A[label=" signs "];
P->Q[class="holds",label=" at post, step done ",constraint=false];M->P[class="holds",label=" there, no way ",constraint=false];J->T[class="holds",label=" loose, chained ",constraint=false];A->G[class="holds",label=" where he is ",constraint=false];P->K[label=" drives, pushes ",constraint=false];
{rank=same;K;P};}'''
LINKS = re.compile(r'(?<![\w#>])([MPKHJAQTULGSR])(\d{1,2})(?!\w)')
rowids = {r[0] for m in MACHINES for r in m['rows']}
def linked(text): return LINKS.sub(lambda x: f'<a href="#{x.group(0)}">{x.group(0)}</a>' if x.group(0) in rowids else x.group(0), text)
for m in MACHINES:
    m['about'] = linked(m['about']); m['rows'] = [(*r[:4], linked(r[4]), linked(r[5]), linked(r[6]), *r[7:]) for r in m['rows']]
# which row sets off which: the full wiring, from the row numbers named in the rows
wires = [(r[0], hit.group(0)) for m in MACHINES for r in m['rows'] for hit in re.finditer(r'(?<=">)[A-Z]\d{1,2}(?=</a>)', r[4] + r[5] + r[6])]
names = {m['id']: m['name'] for m in MACHINES}
def wiring(m):
    out = sorted({(a, b) for a, b in wires if a[0] == m['id'] and b[0] != m['id']}, key=lambda x: (int(x[0][1:]), x[1])); inn = sorted({(a, b) for a, b in wires if b[0] == m['id'] and a[0] != m['id']}, key=lambda x: (int(x[1][1:]), x[0]))
    one = lambda a, b: f'<a href="#{a}">{a}</a> \u2194 <a href="#{b}">{b}</a>'
    return f'<tr><th scope="row"><a href="#m{m["id"]}">{m["id"]}</a></th><td class="ch">{m["name"]}</td><td>{", ".join(one(a, b) for a, b in out) or "none"}</td><td>{", ".join(one(b, a) for a, b in inn) or "none"}</td></tr>'
groups = [('Jobs', 'Q'), ('What can stand in the place of WORKING', 'TULGSR'), ('Everybody and everything that moves', 'MP'), ('Things on deck', 'KHJA')]; by = {m['id']: m for m in MACHINES}
slug = lambda g: 'g-' + g.lower().replace(' ', '-')
nav = ''.join(f'<li><span>{g}</span>' + ''.join(f'<a href="#m{k}">{by[k]["name"]}</a>' for k in ids) + '</li>' for g, ids in groups)
PLUG = 'TULGSR'
def jobDiagram():
    rows = {r[0]: r for r in by['Q']['rows']}; e = lambda a, b, n, more='': f'"{a}"->"{b}"[class="{WHO[rows[n][3]][0]}",label=" {n} "{",style=dashed" if rows[n][3] == "S" else ""}{more}];'
    slot = ''.join(f'"{k}"[label="{by[k]["name"]}",class="stored",width=1.5];' for k in PLUG)
    mid = PLUG[2]
    return dot('digraph{rankdir=LR;compound=true;nodesep=.16;ranksep=.9;' + HEAD + '"_"[shape=circle,label="",width=.13,height=.13,class="dot"];' + ''.join(f'"{s}"[class="st{" end" if s in by["Q"]["end"] else ""}"];' for s in by['Q']['states'] if s != 'WORKING')
      + 'subgraph cluster_w{label="WORKING: one of these";labeljust=l;fontname="Arial";fontsize=12;style="rounded";class="slot";margin=14;' + slot + '}'
      + '"_"->"OPEN"[class="system",label=" Q1 "];' + e('OPEN', 'GATHERING', 'Q2') + e('GATHERING', 'READY', 'Q3') + e('GATHERING', 'OPEN', 'Q8', ',constraint=false') + e('READY', mid, 'Q4', ',lhead=cluster_w') + e(mid, 'DONE', 'Q7', ',ltail=cluster_w') + e('S', 'PAUSED', 'Q5', ',ltail=cluster_w') + e('PAUSED', 'R', 'Q6', ',lhead=cluster_w,constraint=false') + e('READY', 'BROKEN OFF', 'Q9', ',constraint=false') + e('T', 'BROKEN OFF', 'Q10', ',ltail=cluster_w') + '}', 'Job: states, WORKING is a place for another machine')
plain = diagram
def plugDiagram(m):
    others = ', '.join(by[k]['name'] for k in PLUG if k != m['id'])
    return f'<div class="flow"><span>READY</span><a href="#Q4">Q4</a><div class="in"><b>WORKING is now: {m["name"]}</b>{plain(m)}</div><a href="#Q7">Q7</a><span>DONE</span></div>'
diagram = lambda m: jobDiagram() if m['id'] == 'Q' else plugDiagram(m) if m['id'] in PLUG else plain(m)
body = ''.join(f'<h2 id="{slug(g)}">{g}</h2>' + ''.join(section(by[k]) for k in ids) for g, ids in groups)
rules = ''.join(f'<tr><th scope="row">{i}</th><td>{r[0]}</td><td><span class="act a{r[1].split()[0]}">{r[1]}</span></td><td class="lk">{" ".join(f"<a href=#m{k}>{k}</a>" for k in r[2].split(", "))}</td><td>{r[3]}</td></tr>' for i, r in enumerate(RULES, 1))
trouble = ''.join(f'<section><h3>{t}</h3><ol>{"".join(f"<li>{linked(s)}</li>" for s in l)}</ol></section>' for t, l in TROUBLE)
trs = lambda rows: ''.join('<tr>' + ''.join(f'<td{" class=ch" if i == 0 else ""}>{x}</td>' for i, x in enumerate(r)) + '</tr>' for r in rows)
n = sum(len(m['rows']) for m in MACHINES)
page = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deck crew state machines</title>
<meta name="claude:search" content="State machines of everything that moves or works on an aircraft carrier's flight deck: crewmen, tractors, tow bars, weapons carts, jets and each kind of job, with diagrams, tables of every change and the links between them. A technical reference page to read and check.">
{CSS}<style>.slot polygon,.slot path{{fill:#fff7ec;stroke:var(--key);stroke-width:2;stroke-dasharray:7 4}}.slot>text{{fill:var(--key);font-weight:700;font-size:12px}}.flow{{display:flex;align-items:center;gap:10px;font-size:12px;justify-content:center}}.flow>span{{color:var(--dim);border:1px solid var(--line,#cfd6dc);border-radius:9px;padding:6px 10px}}.flow svg{{max-width:100%;height:auto}}.flow .in{{min-width:0;border:2px dashed var(--key);background:#fff7ec;border-radius:12px;padding:10px 14px}}.flow .in b{{color:var(--key);display:block;margin-bottom:6px}}</style></head><body><div class="page">
<nav aria-label="Contents"><ul><li><a href="#top">Overview</a><a href="#rules">Rules between them</a><a href="#wiring">All connections</a></li>{nav}<li><span>More</span><a href="#kinds">All kinds of job</a><a href="#posts">Jackets and posts</a><a href="#trouble">When things go wrong</a><a href="#reuse">What CRC has already</a><a href="#questions">To decide</a></li></ul></nav>
<main id="top"><h1>Deck crew state machines</h1><p>Every person, vehicle, piece of equipment and jet on the flight deck is a thing of its own with its own state. {len(MACHINES)} machines, {n} changes. Draft of 30 December 2026. It continues the <b>Moving jets</b> part of the carrier\u2019s page.</p>
<div class="card"><h3>How the parts affect each other</h3><p>A job says who is needed and where. Each one gets there by himself and reports back. When all are ready, the machine for this kind of job takes the place of WORKING. The job goes on only when the reports are in: these are the arrows that run back.</p>
<div class="leg"><span><i style="background:var(--mid)"></i><b>Stored</b>: we decide it</span><span><i style="background:var(--go)"></i><b>Measured</b>: read from DCS</span><span><i class="l" style="border-color:var(--key)"></i><b>Reports back</b></span></div><div class="wide fig big">{dot(OVER, 'How the parts affect each other')}</div></div>
<h2 id="rules">Rules between them</h2><p>Each one lives in one place in the code.</p><div class="card wide"><table><thead><tr><th>No.</th><th>Rule</th><th>What the system does</th><th>Machines</th><th>Why</th></tr></thead><tbody>{rules}</tbody></table></div>
<h2 id="wiring">All connections</h2><p>Every change that is tied to a change in another machine. Follow a number to its row.</p><div class="card wide"><table><thead><tr><th></th><th>Machine</th><th>Named in its own rows</th><th>Named in the others\u2019 rows</th></tr></thead><tbody>{''.join(wiring(m) for m in MACHINES)}</tbody></table></div>
<div class="leg" style="margin-top:40px"><span><i class="l" style="border-color:var(--person)"></i><b>Person</b> decides</span><span><i class="l" style="border-color:var(--pilot)"></i><b>Pilot</b> does it</span><span><i class="l" style="border-color:var(--dim);border-top-style:dashed"></i><b>System</b> does it by itself</span></div>
{body}
<h2 id="kinds">Kinds of job</h2><p>A kind of job is a row here and one small machine for the place of WORKING. It needs no new crewman, vehicle or movement.</p><div class="card wide"><table><thead><tr><th>Kind</th><th>They gather at</th><th>Posts</th><th>Vehicle</th><th>Equipment</th><th>Its end</th><th>Built in the simulator</th></tr></thead><tbody>{trs(KINDS)}</tbody></table></div>
<h2 id="posts">Jackets and posts</h2><p>A job names its posts, a post names the jackets that may take it.</p><div class="card wide"><table><thead><tr><th>Jacket</th><th>Job on a real ship</th><th>Posts here</th></tr></thead><tbody>{trs(POSTS)}</tbody></table></div>
<h2 id="trouble">When things go wrong</h2><div class="cols">{trouble}</div>
<h2 id="reuse">What CRC has already</h2><p>Checked in the code, so that nothing is built twice.</p><div class="card wide"><table><thead><tr><th>Needed</th><th>Exists</th><th>Result</th></tr></thead><tbody>{trs(REUSE)}</tbody></table></div>
<h2 id="questions">To decide</h2>
<div class="q"><h3>1. Where is somebody while he drives?</h3><p>The people who walk cannot sit down as far as we know. <em>Proposal:</em> a second figure in his jacket rides on the vehicle, and he himself waits where he got on. To be tried in DCS. Otherwise vehicles drive without a visible driver.</p></div>
<div class="q"><h3>2. How many people does each job need?</h3><p><em>Proposal:</em> the number for each post is a value in the ship\u2019s plan, so it can be changed without code. For a tow I would start with your example, one driver and two who walk, and add a director only where the tow passes close to parked jets.</p></div>
<p style="color:var(--dim);font-size:14px;margin-top:30px">Sources: N = CV NATOPS (NAVAIR 00-80T-105), H = your rulings of 30 December, B = built on the branch deck-crew, simulator only, F = the carrier\u2019s page of 26 December, D = seen or read in DCS, own = my proposal, no source found. Times are ours.</p>
</main></div></body></html>'''
(HERE / 'index.html').write_text(page)
for m in MACHINES:
    for r in m['rows']: assert (not r[1] or r[1] in m['states']) and r[2] in m['states'], r
    reached = {r[2] for r in m['rows']}; assert set(m['states']) <= reached, (m['id'], set(m['states']) - reached)
    left = {r[1] for r in m['rows']}; assert set(m['states']) - left <= set(m['end']), ('no way out', m['id'], set(m['states']) - left)
named = {x for r in [r for m in MACHINES for r in m['rows']] for x in re.findall(r'(?<![\w#">])[MPKHJAQTULGSR]\d{1,2}(?!\w)', re.sub('<[^>]*>', '', ' '.join(r[4:7])))}
assert named <= rowids | {'E1'}, named - rowids
print(len(MACHINES), 'machines,', n, 'changes,', len(set(wires)), 'links,', len(page) // 1024, 'KB')
