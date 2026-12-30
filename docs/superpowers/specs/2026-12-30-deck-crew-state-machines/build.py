"""Builds index.html from machines.py with the look and the drawing of the carrier's page (../2026-12-26-carrier-state-machines). nix shell nixpkgs#graphviz -c python3 -B build.py"""
import re, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent; OLD = HERE.parent / '2026-12-26-carrier-state-machines'
sys.path.insert(0, str(HERE))
exec((OLD / 'build.py').read_text().split('OVER = ')[0])            # dot, diagram, table, section: one copy, there
from machines import POSTS, KINDS, EQUIPMENT, STEPS
from board import BOARD, PARTS, check, named
CSS = re.search(r'<style>.*?</style>', (OLD / 'page.html').read_text(), re.S).group(0)
check(MACHINES)
box = lambda k, label, kind: f'{k}[label="{label}",class="{kind}",width=1.7];'
OVER = 'digraph{rankdir=LR;nodesep=.22;ranksep=1.5;' + HEAD + 'Z[label="The deck board\\n\\norders\\ntasks\\nstatus\\nclaims",class="key",width=2.2,height=4.2,fontsize=14];' + box('Q', 'Job', 'stored') + 'W[label="in the place of WORKING:\\nTow, Fuelling, Arming,\\nGuiding a pilot, Launch crew,\\nRecovery watch",class="stored"];X[label="HANDLER, PRIFLY",class="dcs",width=1.7];' + ''.join(box(k, {'B': 'Respot', 'D': 'Landing area', 'Y': 'Catapult', 'E': 'Elevator'}[k], 'dcs') for k in 'BDYE') + ''.join(box(m['id'], m['name'], m['kind']) for m in MACHINES if m['id'] in 'PMKHJAF') + 'X->Z;' + ''.join(f'{k}->Z[dir=both];' for k in 'QWBDYE') + ''.join(f'Z->{k}[dir=both];' for k in 'PMKHJAF') + '}'
LINKS = re.compile(r'(?<![\w#>])([MPKHJAFQTULGSR])(\d{1,2})(?!\w)')
rowids = {r[0] for m in MACHINES for r in m['rows']}
def linked(text): return LINKS.sub(lambda x: f'<a href="#{x.group(0)}">{x.group(0)}</a>' if x.group(0) in rowids else x.group(0), text)
for m in MACHINES:
    m['about'] = linked(m['about']); m['rows'] = [(*r[:4], linked(r[4]), linked(r[5]), linked(r[6]), *r[7:]) for r in m['rows']]
names = {m['id']: m['name'] for m in MACHINES}
boardRows = ''.join(f'<tr><th scope="colgroup" colspan="3">{title} <small>{note}</small></th></tr>' + ''.join(f'<tr><td class="ch">{e[2]}</td><td>{named(MACHINES, e[3])}</td><td>{named(MACHINES, e[4])}</td></tr>' for e in BOARD if e[1] == part) for part, title, note in PARTS)
groups = [('Jobs', 'Q'), ('What can stand in the place of WORKING', 'TULGSR'), ('Everybody and everything that moves', 'MP'), ('Things on deck', 'KHJAF')]; by = {m['id']: m for m in MACHINES}
slug = lambda g: 'g-' + g.lower().replace(' ', '-')
nav = ''.join(f'<li><span>{g}</span>' + ''.join(f'<a href="#m{k}">{by[k]["name"]}</a>' for k in ids) + '</li>' for g, ids in groups)
PLUG = 'TULGSR'
def jobDiagram():
    rows = {r[0]: r for r in by['Q']['rows']}; e = lambda a, b, n, more='': f'"{a}"->"{b}"[class="{WHO[rows[n][3]][0]}",label=" {n} "{",style=dashed" if rows[n][3] == "S" else ""}{more}];'
    slot = ''.join(f'"{k}"[label="{by[k]["name"]}",class="stored",width=1.5];' for k in PLUG)
    mid = PLUG[2]
    return dot('digraph{rankdir=LR;compound=true;nodesep=.16;ranksep=.9;' + HEAD + '"_"[shape=circle,label="",width=.13,height=.13,class="dot"];' + ''.join(f'"{s}"[class="st{" end" if s in by["Q"]["end"] else ""}"];' for s in by['Q']['states'] if s != 'WORKING')
      + 'subgraph cluster_w{label="WORKING: one of these";labeljust=l;fontname="Arial";fontsize=12;style="rounded";class="slot";margin=14;' + slot + '}'
      + '"_"->"OPEN"[class="system",label=" Q1 "];' + e('OPEN', 'GATHERING', 'Q2') + e('GATHERING', 'READY', 'Q3') + e('GATHERING', 'OPEN', 'Q8', ',constraint=false') + e('READY', mid, 'Q4', ',lhead=cluster_w') + e(mid, 'DONE', 'Q7', ',ltail=cluster_w') + e('S', 'PAUSED', 'Q5', ',ltail=cluster_w') + e('PAUSED', 'R', 'Q6', ',lhead=cluster_w,constraint=false') + e('READY', 'BROKEN OFF', 'Q9', ',constraint=false') + e('T', 'BROKEN OFF', 'Q10', ',ltail=cluster_w') + e('PAUSED', 'BROKEN OFF', 'Q11', ',constraint=false') + '}', 'Job: states, WORKING is a place for another machine')
plain = diagram
def plugDiagram(m):
    others = ', '.join(by[k]['name'] for k in PLUG if k != m['id'])
    return f'<div class="flow"><span>READY</span><a href="#Q4">Q4</a><div class="in"><b>WORKING is now: {m["name"]}</b>{plain(m)}</div><a href="#Q7">Q7</a><span>DONE</span></div>'
def steps(m):
    chip = lambda w, st: '<a class="st" href="#board">board: room</a>' if w == 'claim' else f'<a class="st" href="#m{w}">{by[w]["name"]}: {st}</a>'
    return '<h4>What each step asks for, and of whom</h4><div class="wide"><table class="steps"><thead><tr><th>Step</th><th>Task it writes on the board</th><th>It is over when the board says</th></tr></thead><tbody>' + ''.join(f'<tr><td class="ch">{step}</td><td>' + ''.join(f'<div><b>{by[w]["name"]}:</b> {t}</div>' for w, t in tasks) + '</td><td>' + ''.join(f'<div>{t} {chip(w, st)}</div>' for w, st, t in waits) + '</td></tr>' for step, (tasks, waits) in STEPS[m['id']].items()) + '</tbody></table></div><h4>Its changes</h4>'
table0 = table
table = lambda m: (steps(m) if m['id'] in PLUG else '') + table0(m)
diagram = lambda m: jobDiagram() if m['id'] == 'Q' else plugDiagram(m) if m['id'] in PLUG else plain(m)
body = ''.join(f'<h2 id="{slug(g)}">{g}</h2>' + ''.join(section(by[k]) for k in ids) for g, ids in groups)
rules = ''.join(f'<tr><th scope="row">{i}</th><td>{r[0]}</td><td><span class="act a{r[1].split()[0]}">{r[1]}</span></td><td class="lk">{" ".join(f"<a href=#m{k}>{k}</a>" for k in r[2].split(", "))}</td><td>{r[3]}</td></tr>' for i, r in enumerate(RULES, 1))
trouble = ''.join(f'<section><h3>{t}</h3><ol>{"".join(f"<li>{linked(s)}</li>" for s in l)}</ol></section>' for t, l in TROUBLE)
trs = lambda rows: ''.join('<tr>' + ''.join(f'<td{" class=ch" if i == 0 else ""}>{x}</td>' for i, x in enumerate(r)) + '</tr>' for r in rows)
n = sum(len(m['rows']) for m in MACHINES)
page = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deck crew state machines</title>
<meta name="claude:search" content="State machines of everything that moves or works on an aircraft carrier's flight deck: crewmen, tractors, tow bars, weapons carts, jets and each kind of job, with diagrams, tables of every change and the links between them. A technical reference page to read and check.">
{CSS}<style>.slot polygon,.slot path{{fill:#fff7ec;stroke:var(--key);stroke-width:2;stroke-dasharray:7 4}}.slot>text{{fill:var(--key);font-weight:700;font-size:12px}}.st{{display:inline-block;margin:2px 0 2px 6px;padding:1px 8px;border-radius:9px;background:var(--mid);color:var(--ink,#1b2329);font-size:12px;font-weight:600;text-decoration:none}}h4{{margin:18px 0 4px}}.steps td div{{margin:2px 0}}.steps{{table-layout:fixed}}.steps th:nth-child(1),.steps td:nth-child(1){{width:17%}}.steps th:nth-child(2),.steps td:nth-child(2){{width:38%}}.steps th:nth-child(3),.steps td:nth-child(3){{width:45%}}.flow{{display:flex;align-items:center;gap:10px;font-size:12px;justify-content:center}}.flow>span{{color:var(--dim);border:1px solid var(--line,#cfd6dc);border-radius:9px;padding:6px 10px}}.flow svg{{max-width:100%;height:auto}}.flow .in{{min-width:0;border:2px dashed var(--key);background:#fff7ec;border-radius:12px;padding:10px 14px}}.flow .in b{{color:var(--key);display:block;margin-bottom:6px}}</style></head><body><div class="page">
<nav aria-label="Contents"><ul><li><a href="#top">Overview</a><a href="#rules">Rules between them</a><a href="#board">The deck board</a></li>{nav}<li><span>More</span><a href="#kinds">All kinds of job</a><a href="#equipment">Equipment</a><a href="#posts">Jackets and posts</a><a href="#trouble">When things go wrong</a><a href="#reuse">What CRC has already</a><a href="#questions">To decide</a></li></ul></nav>
<main id="top"><h1>Deck crew state machines</h1><p>Every person, vehicle, piece of equipment and jet on the flight deck is a thing of its own with its own state. {len(MACHINES)} machines, {n} changes. Draft of 30 December 2026. It continues the <b>Moving jets</b> part of the carrier\u2019s page.</p>
<div class="card"><h3>One board, and nobody knows anybody else</h3><p>A job writes tasks on the board and waits until it says what the job needs. Everybody reads his own task there, does it, and writes how far he is. When all are ready, the machine for this kind of job takes the place of WORKING.</p>
<div class="leg"><span><i style="background:var(--mid)"></i><b>Stored</b>: we decide it</span><span><i style="background:var(--go)"></i><b>Measured</b>: read from DCS</span></div><div class="wide fig big">{dot(OVER, 'The board and what is tied to it')}</div></div>
<h2 id="rules">Rules between them</h2><p>Each one lives in one place in the code.</p><div class="card wide"><table><thead><tr><th>No.</th><th>Rule</th><th>What the system does</th><th>Machines</th><th>Why</th></tr></thead><tbody>{rules}</tbody></table></div>
<h2 id="board">The deck board</h2><p>All that the machines know of each other. A status is written by the one it is about and by nobody else. What stands here stays true until it changes, so nobody can miss it.</p><div class="card wide"><table><thead><tr><th>Entry</th><th>Written by</th><th>Read by</th></tr></thead><tbody>{boardRows}</tbody></table></div>
<div class="leg" style="margin-top:40px"><span><i class="l" style="border-color:var(--person)"></i><b>Person</b> decides</span><span><i class="l" style="border-color:var(--pilot)"></i><b>Pilot</b> does it</span><span><i class="l" style="border-color:var(--dim);border-top-style:dashed"></i><b>System</b> does it by itself</span></div><p>In the tables, the number of a row in another machine is read from the board or written on it, never sent to the other.</p>
{body}
<h2 id="kinds">Kinds of job</h2><p>A kind of job is a row here and one small machine for the place of WORKING. It needs no new crewman, vehicle or movement.</p><div class="card wide"><table><thead><tr><th>Kind</th><th>Opens and starts only if</th><th>They gather at</th><th>Posts</th><th>Vehicle</th><th>Equipment</th><th>Longest wait</th><th>Its end</th><th>Built in the simulator</th></tr></thead><tbody>{trs(KINDS)}</tbody></table></div>
<h2 id="equipment">Equipment</h2><p>All of these follow the one machine <a href="#mH">Equipment</a>. A kind is a row here.</p><div class="card wide"><table><thead><tr><th>Kind</th><th>Its place</th><th>Carried by</th><th>Goes on only if</th><th>Comes off only if</th><th>Time</th></tr></thead><tbody>{trs(EQUIPMENT)}</tbody></table></div>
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
named = {x for r in [r for m in MACHINES for r in m['rows']] for x in re.findall(r'(?<![\w#">])[MPKHJAFQTULGSR]\d{1,2}(?!\w)', re.sub('<[^>]*>', '', ' '.join(r[4:7])))}
assert named <= rowids | {'E1'}, named - rowids
print(len(MACHINES), 'machines,', n, 'changes,', len(BOARD), 'entries on the board,', len(page) // 1024, 'KB')
