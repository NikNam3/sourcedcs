"""Builds index.html from machines.py with the look and the drawing of the carrier's page (../2026-12-26-carrier-state-machines). nix shell nixpkgs#graphviz -c python3 -B build.py"""
import re, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent; OLD = HERE.parent / '2026-12-26-carrier-state-machines'
sys.path.insert(0, str(HERE))
exec((OLD / 'build.py').read_text().split('OVER = ')[0])            # dot, diagram, table, section: one copy, there
from machines import POSTS, KINDS
import flows as FL
from board import BOARD, PARTS, check, named
CSS = re.search(r'<style>.*?</style>', (OLD / 'page.html').read_text(), re.S).group(0)
check(MACHINES); FL.check({**{m['id']: m['states'] for m in MACHINES}, 'Y': ['SECURED', 'LAUNCHING'], 'D': ['CLOSED', 'FOUL', 'READY']}, {**{m['id']: re.split(r'[,:] ', m['values']) for m in MACHINES}, 'Y': [], 'D': []})
box = lambda k, label, kind: f'{k}[label="{label}",class="{kind}",width=1.7];'
OVER = 'digraph{rankdir=LR;nodesep=.22;ranksep=1.5;' + HEAD + 'Z[label="The deck board\\n\\norders\\ntasks\\nstatus\\nclaims",class="key",width=2.2,height=4.2,fontsize=14];' + box('Q', 'Job', 'stored') + 'X[label="HANDLER, PRIFLY",class="dcs",width=1.7];' + ''.join(box(k, {'B': 'Respot', 'D': 'Landing area', 'Y': 'Catapult', 'E': 'Elevator'}[k], 'dcs') for k in 'BDYE') + ''.join(box(m['id'], m['name'], m['kind']) for m in MACHINES if m['id'] in 'PMKHCOWJAIF') + 'X->Z;' + ''.join(f'{k}->Z[dir=both];' for k in 'QBDYE') + ''.join(f'Z->{k}[dir=both];' for k in 'PMKHCOWJAIF') + '}'
LINKS = re.compile(r'(?<![\w#>])([MPKHCOWJAIFQ])(\d{1,2})(?!\w)')
rowids = {r[0] for m in MACHINES for r in m['rows']}
def linked(text): return LINKS.sub(lambda x: f'<a href="#{x.group(0)}">{x.group(0)}</a>' if x.group(0) in rowids else x.group(0), text)
for m in MACHINES:
    m['about'] = linked(m['about']); m['rows'] = [(*r[:4], linked(r[4]), linked(r[5]), linked(r[6]), *r[7:]) for r in m['rows']]
names = {m['id']: m['name'] for m in MACHINES}
boardRows = ''.join(f'<tr><th scope="colgroup" colspan="3">{title} <small>{note}</small></th></tr>' + ''.join(f'<tr><td class="ch">{e[2]}</td><td>{named(MACHINES, e[3])}</td><td>{named(MACHINES, e[4])}</td></tr>' for e in BOARD if e[1] == part) for part, title, note in PARTS)
groups = [('Everybody and everything', 'QPM'), ('Vehicles and things', 'KHCOW'), ('Jets', 'JAIF')]; by = {m['id']: m for m in MACHINES}
slug = lambda g: 'g-' + g.lower().replace(' ', '-')
nav = ''.join(f'<li><span>{g}</span>' + ''.join(f'<a href="#m{k}">{by[k]["name"]}</a>' for k in ids) + '</li>' for g, ids in groups)
NAMED = {**names, 'Y': 'Catapult', 'D': 'Landing area'}
chip = lambda s: '<a class="st" href="#board">board: room</a>' if s[0] == 'claim' else f'<a class="st" href="#{"m" + s[0] if s[0] in by else "board"}">{NAMED[s[0]]}: {s[1]}</a>'
def flowDiagram(f):
    no = FL.numbered(f); two = lambda t: '\\n'.join(__import__('textwrap').wrap(t, 24)); out = ['digraph{rankdir=TB;nodesep=.35;ranksep=.32;' + HEAD + '"_"[shape=circle,label="",width=.13,height=.13,class="dot"];' + f'"_"->"{f["start"]}"[class="system"];']
    for k, v in f['nodes'].items():
        kind = v[0]; out.append(f'"{k}"[' + {'do': lambda: f'label="{no[k]}  {v[4]}\\n{two(FL.words(v))}",class="stored"', 'ask': lambda: f'shape=diamond,style=filled,margin="0.01,0.01",label="{no[k]}\\n{two(v[1])}",class="key"', 'wait': lambda: f'shape=hexagon,style=filled,label="{no[k]}  wait\\n{two(FL.words(v))}",class="measured"', 'end': lambda: 'label="END",class="st end"'}[kind]() + '];')
        out += [f'"{k}"->"{n}"[class="system"{f",label=<<b> {a} </b>>" if a else ""}];' for a, n in FL.arrows(v)]
    return dot('\n'.join(out) + '}', f['name'] + ': flow')
def flowSection(f):
    no = FL.numbered(f); go = lambda v: ', '.join(f'{a + ": " if a else ""}{no[n]}' for a, n in FL.arrows(v))
    rows = ''.join(f'<tr><th scope="row">{no[k]}</th><td>{ {"do": v[-1], "ask": "question", "wait": "wait"}[v[0]] }</td><td>{"<b>" + v[1] + "</b> " + v[2] if v[0] == "do" else FL.words(v)}</td><td>{chip(FL.seen(v))}</td><td>{go(v)}</td></tr>' for k, v in f['nodes'].items() if v[0] != 'end')
    return f'<section class="m" id="l{f["id"]}"><h3>{f["name"]} <small>for example: {f["goal"]}</small></h3><div class="wide fig">{flowDiagram(f)}</div><div class="wide"><table class="steps"><thead><tr><th>Step</th><th>Who</th><th>What</th><th>Looks at</th><th>Then</th></tr></thead><tbody>{rows}</tbody></table></div></section>'
taskRows = ''.join(f'<tr><td class="ch">{t}</td><td>{FL.WHO[w]}</td><td>{chip((o, st))}</td></tr>' for t, (w, o, st) in FL.TASKS.items())
body = '<h2 id="flows">Flows</h2><p>What a job does while it is WORKING, one flow for each kind. A <b>box</b> is one task for one post (all: each of them the same) and is over when the thing itself says so. A <b>diamond</b> is a question the board answers at once. A <b>hexagon</b> waits for one thing.</p>' + ''.join(map(flowSection, FL.FLOWS)) + '<h3 id="tasks">All tasks there are</h3><div class="card wide"><table><thead><tr><th>Task</th><th>Done by</th><th>Over when</th></tr></thead><tbody>' + taskRows + '</tbody></table></div>' + ''.join(f'<h2 id="{slug(g)}">{g}</h2>' + ''.join(section(by[k]) for k in ids) for g, ids in groups)
rules = ''.join(f'<tr><th scope="row">{i}</th><td>{r[0]}</td><td><span class="act a{r[1].split()[0]}">{r[1]}</span></td><td class="lk">{" ".join(f"<a href=#m{k}>{k}</a>" for k in r[2].split(", "))}</td><td>{r[3]}</td></tr>' for i, r in enumerate(RULES, 1))
trouble = ''.join(f'<section><h3>{t}</h3><ol>{"".join(f"<li>{linked(s)}</li>" for s in l)}</ol></section>' for t, l in TROUBLE)
trs = lambda rows: ''.join('<tr>' + ''.join(f'<td{" class=ch" if i == 0 else ""}>{x}</td>' for i, x in enumerate(r)) + '</tr>' for r in rows)
n = sum(len(m['rows']) for m in MACHINES)
page = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deck crew state machines</title>
<meta name="claude:search" content="State machines of everything that moves or works on an aircraft carrier's flight deck: crewmen, tractors, tow bars, weapons carts, jets and each kind of job, with diagrams, tables of every change and the links between them. A technical reference page to read and check.">
{CSS}<style>.st{{display:inline-block;margin:2px 0 2px 6px;padding:1px 8px;border-radius:9px;background:var(--mid);color:var(--ink,#1b2329);font-size:12px;font-weight:600;text-decoration:none}}.steps td div{{margin:2px 0}}.steps{{table-layout:fixed}}.steps th:nth-child(1){{width:9%}}.steps th:nth-child(2){{width:13%}}.steps th:nth-child(3){{width:36%}}.steps th:nth-child(4){{width:27%}}</style></head><body><div class="page">
<nav aria-label="Contents"><ul><li><a href="#top">Overview</a><a href="#rules">Rules between them</a><a href="#board">The deck board</a></li><li><span>Flows</span>{''.join(f'<a href="#l{l["id"]}">{l["name"]}</a>' for l in FL.FLOWS)}<a href="#tasks">All tasks</a></li>{nav}<li><span>More</span><a href="#kinds">All kinds of job</a><a href="#posts">Jackets and posts</a><a href="#trouble">When things go wrong</a><a href="#reuse">What CRC has already</a><a href="#questions">To decide</a></li></ul></nav>
<main id="top"><h1>Deck crew state machines</h1><p>Every person, vehicle, piece of equipment and jet on the flight deck is a thing of its own with its own state. {len(MACHINES)} machines, {n} changes, {len(FL.FLOWS)} flows. Draft of 30 December 2026. It continues the <b>Moving jets</b> part of the carrier\u2019s page.</p>
<div class="card"><h3>One board, and nobody knows anybody else</h3><p>A job writes tasks on the board and waits until it says what the job needs. Everybody reads his own task there, does it, and writes how far he is. When all are ready, the job goes through the flow of its kind.</p>
<div class="leg"><span><i style="background:var(--mid)"></i><b>Stored</b>: we decide it</span><span><i style="background:var(--go)"></i><b>Measured</b>: read from DCS</span></div><div class="wide fig big">{dot(OVER, 'The board and what is tied to it')}</div></div>
<h2 id="rules">Rules between them</h2><p>Each one lives in one place in the code.</p><div class="card wide"><table><thead><tr><th>No.</th><th>Rule</th><th>What the system does</th><th>Machines</th><th>Why</th></tr></thead><tbody>{rules}</tbody></table></div>
<h2 id="board">The deck board</h2><p>All that the machines know of each other. A status is written by the one it is about and by nobody else. What stands here stays true until it changes, so nobody can miss it.</p><div class="card wide"><table><thead><tr><th>Entry</th><th>Written by</th><th>Read by</th></tr></thead><tbody>{boardRows}</tbody></table></div>
<div class="leg" style="margin-top:40px"><span><i class="l" style="border-color:var(--person)"></i><b>Person</b> decides</span><span><i class="l" style="border-color:var(--pilot)"></i><b>Pilot</b> does it</span><span><i class="l" style="border-color:var(--dim);border-top-style:dashed"></i><b>System</b> does it by itself</span></div><p>In the tables, the number of a row in another machine is read from the board or written on it, never sent to the other.</p>
{body}
<h2 id="kinds">Kinds of job</h2><p>A kind of job is a row here and a flow. It needs no new crewman, vehicle or movement.</p><div class="card wide"><table><thead><tr><th>Kind</th><th>Opens and starts only if</th><th>They gather at</th><th>Posts</th><th>Vehicle</th><th>Things</th><th>Longest wait</th><th>Its end</th><th>Built in the simulator</th></tr></thead><tbody>{trs(KINDS)}</tbody></table></div>
<h2 id="posts">Jackets and posts</h2><p>A job names its posts, a post names the jackets that may take it.</p><div class="card wide"><table><thead><tr><th>Jacket</th><th>Job on a real ship</th><th>Posts here</th></tr></thead><tbody>{trs(POSTS)}</tbody></table></div>
<h2 id="trouble">When things go wrong</h2><div class="cols">{trouble}</div>
<h2 id="reuse">What CRC has already</h2><p>Checked in the code, so that nothing is built twice.</p><div class="card wide"><table><thead><tr><th>Needed</th><th>Exists</th><th>Result</th></tr></thead><tbody>{trs(REUSE)}</tbody></table></div>
<h2 id="questions">To decide</h2>
<div class="q"><h3>1. Where is somebody while he drives?</h3><p>The people who walk cannot sit down as far as we know. <em>Proposal:</em> a second figure in his jacket rides on the vehicle, and he himself waits where he got on. To be tried in DCS. Otherwise vehicles drive without a visible driver.</p></div>
<div class="q"><h3>3. What do chocks, hose and weapons look like?</h3><p>Their names in DCS have still to be looked up. A thing without a model works all the same, it is just not seen.</p></div>
<div class="q"><h3>2. How many people does each job need?</h3><p><em>Proposal:</em> the number for each post is a value in the ship\u2019s plan, so it can be changed without code. For a tow I would start with your example, one driver and two who walk, and add a director only where the tow passes close to parked jets.</p></div>
<p style="color:var(--dim);font-size:14px;margin-top:30px">Sources: N = CV NATOPS (NAVAIR 00-80T-105), H = your rulings of 30 December, B = built on the branch deck-crew, simulator only, F = the carrier\u2019s page of 26 December, D = seen or read in DCS, own = my proposal, no source found. Times are ours.</p>
</main></div></body></html>'''
(HERE / 'index.html').write_text(page)
for m in MACHINES:
    for r in m['rows']: assert (not r[1] or r[1] in m['states']) and r[2] in m['states'], r
    reached = {r[2] for r in m['rows']}; assert set(m['states']) <= reached, (m['id'], set(m['states']) - reached)
    left = {r[1] for r in m['rows']}; assert set(m['states']) - left <= set(m['end']), ('no way out', m['id'], set(m['states']) - left)
print(len(MACHINES), 'machines,', n, 'changes,', len(BOARD), 'entries on the board,', len(page) // 1024, 'KB')
