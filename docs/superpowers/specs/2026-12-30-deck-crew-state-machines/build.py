"""Builds index.html from machines.py with the look and the drawing of the carrier's page (../2026-12-26-carrier-state-machines). nix shell nixpkgs#graphviz -c python3 -B build.py"""
import re, sys
from pathlib import Path
HERE = Path(__file__).resolve().parent; OLD = HERE.parent / '2026-12-26-carrier-state-machines'
sys.path.insert(0, str(HERE))
exec((OLD / 'build.py').read_text().split('OVER = ')[0])            # dot, diagram, table, section: one copy, there
from messages import JOBS
from machines import POSTS, KINDS, PILOT, CHIEF, QUEUE, IDLE, CALLS
drawn = diagram
def diagram(m): return drawn({**m, 'states': m['states'] + ['any state']} if any(r[1] == 'any state' for r in m['rows']) else m)
import flows as FL
from board import BOARD, PARTS, check, named
CSS = re.search(r'<style>.*?</style>', (OLD / 'page.html').read_text(), re.S).group(0)
check(MACHINES); FL.check({**{m['id']: m['states'] for m in MACHINES}, 'Y': ['SECURED', 'LAUNCHING'], 'D': ['CLOSED', 'FOUL', 'READY'], 'E': ['AT DECK', 'GOING DOWN', 'AT HANGAR', 'GOING UP']}, {**{m['id']: re.split(r'[,:] ', m['values']) for m in MACHINES}, 'Y': ['jet of its crew'], 'D': [], 'E': []})
box = lambda k, label, kind: f'{k}[label="{label}",class="{kind}",width=1.7];'
OVER = 'digraph{rankdir=LR;nodesep=.22;ranksep=1.5;' + HEAD + 'board[label="The deck board\\n\\norders\\ntasks\\nstatus\\nclaims",class="key",width=2.2,height=4.2,fontsize=14];' + box('Q', 'Job', 'stored') + 'person[label="HANDLER, PRIFLY",class="dcs",width=1.7];' + ''.join(box(k, {'D': 'Landing area', 'Y': 'Catapult', 'E': 'Elevator'}[k], 'dcs') for k in 'DYE') + ''.join(box(m['id'], m['name'], m['kind']) for m in MACHINES if m['id'] in 'BXPMKHCOWJAZIF') + 'person->board;' + ''.join(f'{k}->board[dir=both];' for k in 'QDYE') + ''.join(f'board->{k}[dir=both];' for k in 'BXPMKHCOWJAZIF') + '}'
LINKS = re.compile(r'(?<![\w#>])([MPKHCOWJAIFQZBX])(\d{1,2})(?!\w)')
rowids = {r[0] for m in MACHINES for r in m['rows']}
def linked(text): return LINKS.sub(lambda x: f'<a href="#{x.group(0)}">{x.group(0)}</a>' if x.group(0) in rowids else x.group(0), text)
for m in MACHINES:
    m['about'] = linked(m['about']); m['rows'] = [(*r[:4], linked(r[4]), linked(r[5]), linked(r[6]), *r[7:]) for r in m['rows']]
names = {m['id']: m['name'] for m in MACHINES}
boardRows = ''.join(f'<tr><th scope="colgroup" colspan="3">{title} <small>{note}</small></th></tr>' + ''.join(f'<tr><td class="ch">{e[2]}</td><td>{named(MACHINES, e[3])}</td><td>{named(MACHINES, e[4])}</td></tr>' for e in BOARD if e[1] == part) for part, title, note in PARTS)
groups = [('Who decides', 'BX'), ('Everybody and everything', 'QPM'), ('Vehicles and things', 'KHOW'), ('Jets', 'JCAZIF')]; by = {m['id']: m for m in MACHINES}
slug = lambda g: 'g-' + g.lower().replace(' ', '-')
nav = ''.join(f'<li><span>{g}</span>' + ''.join(f'<a href="#m{k}">{by[k]["name"]}</a>' for k in ids) + '</li>' for g, ids in groups)
NAMED = {**names, 'Y': 'Catapult', 'D': 'Landing area', 'E': 'Elevator'}
chip = lambda s: '<a class="st" href="#board">board: ground given</a>' if s[0] == 'claim' else f'<a class="st" href="#{"m" + s[0] if s[0] in by else "board"}">{NAMED[s[0]]}: {s[1]}</a>'
def flowDiagram(f):
    no = FL.numbered(f); two = lambda t: '\\n'.join(__import__('textwrap').wrap(t, 24)); out = ['digraph{rankdir=TB;nodesep=.35;ranksep=.32;' + HEAD + '"_"[shape=circle,label="",width=.13,height=.13,class="dot"];' + f'"_"->"{f["start"]}"[class="system"];']
    for k, v in f['nodes'].items():
        look = {'ask': 'shape=diamond,style=filled,margin="0.01,0.01",class="key"', 'wait': 'shape=hexagon,style=filled,class="measured"', 'end': 'class="st end"', 'call': 'class="call"'}.get(v[0], 'class="stored"'); title = {'ask': no[k], 'end': 'END', 'call': f'{no[k]}  flow'}.get(v[0], f'{no[k]}  {FL.who(v)}'); out.append(f'"{k}"[label="{title}{chr(92) + "n" + two(FL.words(v)) if FL.words(v) else ""}",{look}];')
        out += [f'"{k}"->"{n}"[class="system"{f",label=<<b> {a} </b>>" if a else ""}];' for a, n in FL.arrows(v)]
    return dot('\n'.join(out) + '}', f['name'] + ': flow')
def flowSection(f):
    no = FL.numbered(f); go = lambda v: ', '.join(f'{a + ": " if a else ""}{no[n]}' for a, n in FL.arrows(v))
    told = lambda v: f'<a href="#l{v[1]}">{FL.NAME[v[1]]}</a> ({v[2]})' if v[0] == 'call' else re.sub('^(go to|go along|work on|signal|assign|hand over): ', r'<b>\1</b> ', FL.words(v))
    rows = ''.join(f'<tr><th scope="row">{no[k]}</th><td>{FL.who(v)}</td><td>{told(v)}</td><td>{chip(FL.seen(v)) if FL.seen(v) else "its end"}</td><td>{go(v)}</td></tr>' for k, v in f['nodes'].items() if v[0] != 'end')
    return f'<section class="m" id="l{f["id"]}"><h3>{f["name"]}{" (agreed, not in the code yet)" if f["isPlanned"] else ""} <small>for example: {f["goal"]}{"; " + f["small"] if "small" in f else ""}</small></h3>{"<p>" + f["note"] + "</p>" if "note" in f else ""}<div class="wide fig">{flowDiagram(f)}</div><div class="wide"><table class="steps"><thead><tr><th>Step</th><th>Who</th><th>What</th><th>Looks at</th><th>Then</th></tr></thead><tbody>{rows}</tbody></table></div></section>'
taskRows = ''.join(f'<tr><td class="ch">{a} <small>({blanks})</small></td><td><a class="st" href="#{"m" + c if c in by else "board"}">{NAMED[c]}</a></td><td>{chip(end) if end else "DCS says so" if c == "Y" else "the thing has that state"}</td><td>{old}</td></tr>' for a, blanks, c, end, old in FL.ACTIONS)
says = lambda r, no: no in re.findall(r'\b[A-Z]\d+\b', re.sub('<[^>]*>', '', r[4]))
def workRows():
    for i in FL.THINGS:
        rows = by[i]['rows']
        for r in rows:
            if says(r, 'P4'):
                done = next(x for x in rows if x[1] == r[2] and says(x, 'P5')); yield f'<tr><td class="ch">{by[i]["name"]}</td><td>{r[1]}</td><td><a class="st" href="#m{i}">{done[2]}</a></td><td>{re.sub(r"\b([A-Z]\d+)\b", lambda m: f"<a href=#{m[1]}>{m[1]}</a>", r[5]) if r[5] and "<a" not in r[5] else r[5] or "always"}</td></tr>'
can = {(i, x[2]) for i in FL.THINGS for x in by[i]['rows'] if says(x, 'P5')}; asked = {(v[2], v[3]) for f in FL.FLOWS for v in f['nodes'].values() if v[0] == 'work'}
assert asked == can, ('worked on but not possible, or possible and never done', asked ^ can)
body = '<h2 id="flows">Flows</h2><p>What a job does while it is WORKING. Everything is done with five actions, <b>go to</b>, <b>work on</b>, <b>signal</b>, <b>assign</b> and <b>hand over</b>. A <b>diamond</b> is a question, answered at once. A <b>hexagon</b> waits for one thing. A <b>violet box</b> runs another flow to its end and then goes on.</p>' + '<h3 id="tasks">The five actions</h3><div class="card wide"><table><thead><tr><th>Action</th><th>Carried out by</th><th>Over when</th><th>Does all of this</th></tr></thead><tbody>' + taskRows + '</tbody></table></div><h3>The two kinds of route</h3><div class="card wide"><table><thead><tr><th>Route</th><th>To</th><th>Once it is set</th><th>If it is blocked</th><th>For example</th></tr></thead><tbody><tr><td class="ch">static <small>(go to)</small></td><td>a place</td><td>never changed; all of it stands on the board, so others plan round it</td><td>he waits; if it stays shut it is given up and a new one is set</td><td>a crewman to the bar rack, a tractor with a jet to elevator 2</td></tr><tr><td class="ch">dynamic <small>(go along)</small></td><td>a thing that can move</td><td>worked out anew every second; only its next metres stand on the board</td><td>the next second gives another one</td><td>a crewman beside a tractor or a moving jet</td></tr></tbody></table></div><h3>What can be worked on</h3><div class="card wide"><table><thead><tr><th>Thing</th><th>From</th><th>New state</th><th>Only if</th></tr></thead><tbody>' + ''.join(workRows()) + '</tbody></table></div>' + ''.join(map(flowSection, FL.FLOWS)) + ''.join(f'<h2 id="{slug(g)}">{g}</h2>' + ''.join(section(by[k]) for k in ids) for g, ids in groups)
rules = ''.join(f'<tr><th scope="row">{i}</th><td>{r[0]}</td><td><span class="act a{r[1].split()[0]}">{r[1]}</span></td><td class="lk">{" ".join(f"<a href=#m{k}>{k}</a>" for k in r[2].split(", "))}</td><td>{r[3]}</td></tr>' for i, r in enumerate(RULES, 1))
trouble = ''.join(f'<section><h3>{t}</h3><ol>{"".join(f"<li>{linked(s)}</li>" for s in l)}</ol></section>' for t, l in TROUBLE)
trs = lambda rows: ''.join('<tr>' + ''.join(f'<td{" class=ch" if i == 0 else ""}>{x}</td>' for i, x in enumerate(r)) + '</tr>' for r in rows)
n = sum(len(m['rows']) for m in MACHINES)
page = f'''<!DOCTYPE html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deck crew state machines</title>
<meta name="claude:search" content="State machines of everything that moves or works on an aircraft carrier's flight deck: crewmen, tractors, tow bars, weapons carts, jets and each kind of job, with diagrams, tables of every change and the links between them. A technical reference page to read and check.">
{CSS}<style>g.call path,g.call polygon{{fill:#e5dbff;stroke:#7048b6}}g.call text{{fill:#2b1a55}}.st{{display:inline-block;margin:2px 0 2px 6px;padding:1px 8px;border-radius:9px;background:var(--mid);color:var(--ink,#1b2329);font-size:12px;font-weight:600;text-decoration:none}}.steps td div{{margin:2px 0}}.steps{{table-layout:fixed}}.steps th:nth-child(1){{width:9%}}.steps th:nth-child(2){{width:13%}}.steps th:nth-child(3){{width:36%}}.steps th:nth-child(4){{width:27%}}</style></head><body><div class="page">
<nav aria-label="Contents"><ul><li><a href="#top">Overview</a><a href="#rules">Rules between them</a><a href="#board">The deck board</a></li><li><span>Flows</span><a href="#tasks">The five actions</a>{''.join(f'<a href="#l{l["id"]}">{l["name"]}</a>' for l in FL.FLOWS)}</li>{nav}<li><span>More</span><a href="#chief">Who gets which job when</a><a href="#prio">Priority of each job</a><a href="#idle">People with nothing to do</a><a href="#calls">What is heard on deck</a><a href="#kinds">All kinds of job</a><a href="#posts">Jackets and posts</a><a href="#pilot">When a pilot does something else</a><a href="#trouble">When things go wrong</a><a href="#reuse">What CRC has already</a><a href="#questions">To decide</a></li></ul></nav>
<main id="top"><h1>Deck crew state machines</h1><p>Every person, vehicle, piece of equipment and jet on the flight deck is a thing of its own with its own state. {len(MACHINES)} machines, {n} changes, {len(FL.FLOWS)} flows. Draft of 30 December 2026. It continues the <b>Moving jets</b> part of the carrier\u2019s page.</p>
<div class="card"><h3>One board, and nobody knows anybody else</h3><p>A job writes tasks on the board and waits until it says what the job needs. Everybody reads his own task there, does it, and writes how far he is. When all are ready, the job goes through the flow of its kind.</p>
<div class="leg"><span><i style="background:var(--mid)"></i><b>Stored</b>: we decide it</span><span><i style="background:var(--go)"></i><b>Measured</b>: read from DCS</span></div><div class="wide fig big">{dot(OVER, 'The board and what is tied to it')}</div></div>
<h2 id="rules">Rules between them</h2><p>Each one lives in one place in the code.</p><div class="card wide"><table><thead><tr><th>No.</th><th>Rule</th><th>What the system does</th><th>Machines</th><th>Why</th></tr></thead><tbody>{rules}</tbody></table></div>
<h2 id="board">The deck board</h2><p>All that the machines know of each other. A status is written by the one it is about and by nobody else. What stands here stays true until it changes, so nobody can miss it.</p><div class="card wide"><table><thead><tr><th>Entry</th><th>Written by</th><th>Read by</th></tr></thead><tbody>{boardRows}</tbody></table></div>
<div class="leg" style="margin-top:40px"><span><i class="l" style="border-color:var(--person)"></i><b>Person</b> decides</span><span><i class="l" style="border-color:var(--pilot)"></i><b>Pilot</b> does it</span><span><i class="l" style="border-color:var(--dim);border-top-style:dashed"></i><b>System</b> does it by itself</span></div><p>In the tables, the number of a row in another machine is read from the board or written on it, never sent to the other.</p>
{body}
<h2 id="chief">Who gets which job when</h2><p>{", ".join(f"<b>{a}</b> decides {c}" for a, c in CHIEF)}.</p><div class="card wide"><table><thead><tr><th>Rule</th><th>Why</th></tr></thead><tbody>{trs(QUEUE)}</tbody></table></div>
<h2 id="prio">Priority of each job</h2><p>1 is the highest. It counts for ground and for people. Players are above all of it: they cannot be stopped. <b>Same number:</b> two tows go in the planner’s order, else whoever is there first finishes his step. <b>What a higher job waits for</b> gets that job’s number. <b>Small tasks inside a job</b> have the number of their job.</p><div class="card wide"><table><thead><tr><th>Priority</th><th>Job</th><th>Who</th><th>When a higher one needs his ground, he first</th></tr></thead><tbody>{trs(JOBS)}</tbody></table></div>
<h2 id="idle">People with nothing to do</h2><div class="card wide"><table><thead><tr><th>Job</th><th>Of a hundred who are free</th><th>What and how long</th></tr></thead><tbody>{trs(IDLE)}</tbody></table></div>
<h2 id="calls">What is heard on deck</h2><p>DCS\u2019s own announcements are off. One call at a time, urgent ones interrupt, old ones are dropped. Sound in DCS has still to be tried.</p><div class="card wide"><table><thead><tr><th>Call</th><th>When</th><th>Who hears it</th></tr></thead><tbody>{trs(CALLS)}</tbody></table></div>
<h2 id="kinds">Kinds of job</h2><p>A kind of job is a row here and a flow. It needs no new crewman, vehicle or movement.</p><div class="card wide"><table><thead><tr><th>Kind</th><th>Opens and starts only if</th><th>They gather at</th><th>Posts</th><th>Vehicle</th><th>Things</th><th>Longest wait</th><th>Its end</th><th>Built in the simulator</th></tr></thead><tbody>{trs(KINDS)}</tbody></table></div>
<h2 id="posts">Jackets and posts</h2><p>A job names its posts, a post names the jackets that may take it.</p><div class="card wide"><table><thead><tr><th>Jacket</th><th>Job on a real ship</th><th>Posts here</th></tr></thead><tbody>{trs(POSTS)}</tbody></table></div>
<h2 id="pilot">When a pilot does something else</h2><p>At every step the pilot may do anything, or nothing. The deck follows him and goes on.</p><div class="card wide"><table><thead><tr><th>When</th><th>He</th><th>We</th></tr></thead><tbody>{trs([(a, b, linked(c)) for a, b, c in PILOT])}</tbody></table></div>
<h2 id="trouble">When things go wrong</h2><div class="cols">{trouble}</div>
<h2 id="reuse">What CRC has already</h2><p>Checked in the code, so that nothing is built twice.</p><div class="card wide"><table><thead><tr><th>Needed</th><th>Exists</th><th>Result</th></tr></thead><tbody>{trs(REUSE)}</tbody></table></div>
<h2 id="questions">To decide</h2>
<div class="q"><h3>1. What do chocks, hose and weapons look like?</h3><p>Their names in DCS have still to be looked up. A thing without a model works all the same, it is just not seen.</p></div>
<div class="q"><h3>2. What has still to be tried for a player\u2019s jet?</h3><p>Whether DCS launches a jet that never saluted at its parking place; whether the server sees the exterior lights, the hook, the wings and the engines; whether players see a sign we give. Without the lights the thumbs up is taken in the radio menu. Without signs a short text stands in for each.</p></div>
<p style="color:var(--dim);font-size:14px;margin-top:30px">Sources: N = CV NATOPS (NAVAIR 00-80T-105), H = your rulings of 30 December, B = built on the branch deck-crew, simulator only, F = the carrier\u2019s page of 26 December, D = seen or read in DCS, own = my proposal, no source found. Times are ours.</p>
</main></div></body></html>'''
(HERE / 'index.html').write_text(page)
for m in MACHINES:
    for r in m['rows']: assert (r[1] in ('', 'any state') or r[1] in m['states']) and r[2] in m['states'], r
    reached = {r[2] for r in m['rows']}; assert set(m['states']) <= reached, (m['id'], set(m['states']) - reached)
    left = {r[1] for r in m['rows']}; assert set(m['states']) - left <= set(m['end']), ('no way out', m['id'], set(m['states']) - left)
print(len(MACHINES), 'machines,', n, 'changes,', len(BOARD), 'entries on the board,', len(page) // 1024, 'KB')
