"""Builds index.html from machines.py. Needs Graphviz: nix shell nixpkgs#graphviz -c python3 build.py"""
import html, re, subprocess
from pathlib import Path
from machines import EVENTS, MACHINES, RULES, TROUBLE, REUSE
HERE = Path(__file__).parent
WHO = {'P': ('person', 'Person'), 'S': ('system', 'System'), 'A': ('pilot', 'Pilot')}

def dot(src, title):
    svg = subprocess.run(['dot', '-Tsvg'], input=src, capture_output=True, text=True, check=True).stdout
    svg = svg[svg.index('<svg'):]
    w = round(float(re.search(r'width="([\d.]+)pt"', svg).group(1)) * 1.12)
    svg = re.sub(r'width="[\d.]+pt" height="[\d.]+pt"', f'style="width:{w}px" role="img" aria-label="{title}"', svg, count=1)
    svg = re.sub(r'<title>.*?</title>', '', svg, flags=re.S)
    return re.sub(r' (id|font-family|font-size|xmlns:xlink)="[^"]*"', '', svg)

HEAD = 'bgcolor="transparent";node[shape=box,style="rounded,filled",fontname="Arial",fontsize=12,height=.38,margin="0.16,0.06"];edge[fontname="Arial",fontsize=11,arrowsize=.7];'
def diagram(m):
    q = lambda s: '"' + s + '"'
    out = ['digraph{rankdir=LR;nodesep=.42;ranksep=.75;' + HEAD]
    for s in m['states']: out.append(f'{q(s)}[class="st{" end" if s in m["end"] else ""}{" key" if s in ("COMMENCED", "STEADY") else ""}"];')
    pairs = {}
    for r in m['rows']:
        if r[1]: pairs.setdefault((r[1], r[2], r[3]), []).append(r[0])
    if m['start']:
        first = [r for r in m['rows'] if not r[1]]
        out.append(f'"_"[shape=circle,label="",width=.13,height=.13,class="dot"];"_"->{q(m["start"])}[class="{WHO[first[0][3]][0] if first else "system"}",label="{" " + first[0][0] if first else ""}"];')
    for (a, b, w), ids in pairs.items():
        back = m['states'].index(b) < m['states'].index(a)
        out.append(f'{q(a)}->{q(b)}[class="{WHO[w][0]}",label=" {", ".join(ids)} "{",constraint=false" if back else ""}{",style=dashed" if w == "S" else ""}];')
    return dot('\n'.join(out) + '}', m['name'] + ': states')

def table(m):
    rows = ''.join(f'<tr id="{r[0]}"><th scope="row" class="{WHO[r[3]][0]}">{r[0]}</th><td class="ch">{(r[1] + " \u2192 ") if r[1] else ""}{r[2]}</td><td><span class="who {WHO[r[3]][0]}">{WHO[r[3]][1]}</span>{r[4]}</td><td>{r[5]}</td><td>{r[6]}{f"<i>{r[7]}</i>" if r[7] else ""}</td><td class="src">{r[8]}</td></tr>' for r in m['rows'])
    return f'<div class="wide"><table><thead><tr><th>No.</th><th>Change</th><th>Triggered by</th><th>Only if</th><th>What follows, what is said</th><th>Source</th></tr></thead><tbody>{rows}</tbody></table></div>'

def section(m):
    return f'''<section class="m" id="m{m['id']}"><h3><b>{m['id']}</b>{m['name']} <small>{m['sub']}</small></h3><p>{m['about']}</p>
<dl><dt>Set by</dt><dd>{m['owner']}</dd><dt>Kind</dt><dd><span class="tag {m['kind']}">{m['kind']}</span></dd><dt>Holds</dt><dd>{m['values']}</dd><dt>Lives in</dt><dd>{m['where']}</dd></dl>
<div class="wide fig">{diagram(m)}</div>{table(m)}</section>'''

OVER = 'digraph{rankdir=LR;nodesep=.36;ranksep=.5;' + HEAD + '''
W[label="Windows",class="stored"];P[label="Route planner",class="calc"];H[label="Steering",class="stored"];DCS[label="Ships in DCS",class="dcs"];C[label="Carrier",class="measured"];S[label="Escorts",class="measured"];F[label="Formation",class="measured"];D[label="Landing area",class="stored"];Y[label="Catapults",class="stored"];K[label="Case",class="stored"];L[label="Delta",class="stored"];A[label="Aircraft",class="measured"];O[label="Record: launch",class="stored"];R[label="Record: recovery",class="stored"];T[label="Tanking",class="stored"];G[label="Record: tanker",class="stored"];V[label="Tanker\'s pilot",class="calc"];B[label="Respot",class="stored"];J[label="Cold jets",class="stored"];X[label="Room: catapults, spots,
landing area",class="measured"];E[label="Elevators",class="stored"];
W->P[label=" when to be steady "];H->P[label=" track or by hand "];P->DCS[label=" one route per ship "];DCS->C[label=" measured "];DCS->S[label=" measured "];S->F;C->D[label=" STEADY lets it open "];W->D[label=" OPEN lets it open "];C->Y;W->Y;Y->O[label=" LAUNCHING "];D->Y[label=" not 3 and 4 ",constraint=false];D->R[label=" READY "];K->R[label=" which procedure "];K->O;L->R[label=" new times "];T->R[label=" fuel "];G->T[label=" sweet, give "];W->G[label=" a tanker for it "];T->V[label=" hawk the jet,\n keep your route "];A->O[label=" leaves the deck "];A->R[label=" lands, bolters "];A->D[label=" in the wires "];
D->S[class="holds",label=" keep the paths clear ",constraint=false];R->P[class="holds",label=" COMMENCED: do not turn ",constraint=false];L->W[class="holds",label=" later ramp time ",constraint=false];V->A[label=" flies it ",constraint=false];W->B[label=" launch or recovery next "];B->J[label=" who must move "];J->X[label=" what is in the way "];J->E[label=" lower, raise "];X->D[label=" landing area clear "];X->O[label=" free catapult, spot "];D->J[class="holds",label=" no tow across ",constraint=false];{rank=same;W;H};{rank=same;D;Y;F};{rank=same;O;R};}'''
THREE = 'digraph{rankdir=LR;nodesep=.4;ranksep=1.1;' + HEAD + '''
C[label="Controllers",class="st"];R[label="Flight record\\none for 1 to N aircraft",class="stored"];A[label="Aircraft\\none for each airframe",class="measured"];P[label="Player",class="st"];V[label="Tanker\'s pilot\\n(crc-sync)",class="calc"];
C->R[label=" decide "];R->C[label=" strips, panels "];A->R[label=" reports: took off, in the wires, fuel flows, gone "];R->V[label=" what a pilot is told "];V->A[label=" flies a tanker "];P->A[label=" flies a jet "];C->P[label=" radio ",constraint=false];}'''
HANDS = 'digraph{rankdir=LR;nodesep=.4;ranksep=.62;' + HEAD + '''node[class="st"];
PRIFLY1[label="PRIFLY"];DEP[label="DEPARTURE"];FAC[label="FACSFAC"];STRIKE[label="STRIKE"];MAR[label="MARSHAL"];APP[label="APPROACH\\nA or B"];LSO[label="LSO",class="dcs"];PRIFLY2[label="PRIFLY"];
PRIFLY1->DEP[label=" Case I: 5 NM \\n II, III: at launch "];DEP->FAC[label=" on top \\n or kilo "];FAC->STRIKE[label=" before \\n 50 NM "];STRIKE->MAR[label=" about \\n 50 NM "];MAR->APP[label=" II, III: before \\n 5,000 ft "];APP->LSO[label=" III: ball "];MAR->PRIFLY2[label=" I: 10 NM "];APP->PRIFLY2[label=" II: ship \\n in sight "];PRIFLY2->LSO[label=" ball "];}'''

def timeline():
    X0, W, T1 = 96, 1004, 95; x = lambda t: X0 + t / T1 * W
    lanes = [
     ('Launch', [(0, 5, 'PLANNED', 'lo'), (5, 20, 'OPEN', 'go'), (20, 95, 'DONE', 'lo')]), ('Recovery', [(0, 5, 'PLANNED', 'lo'), (5, 25, 'LOCKED', 'mid'), (25, 45, 'OPEN', 'go'), (45, 95, 'DONE', 'lo')]),
     ('Carrier', [(0, 5, 'STEADYING', 'mid'), (5, 45, 'STEADY', 'go'), (45, 51, 'TURNING', 'warn'), (51, 84, 'ON THE WAY', 'lo'), (84, 90, 'TURNING', 'warn'), (90, 95, 'STEADYING', 'mid')]),
     ('Escorts', [(0, 45, 'IN STATION', 'go'), (45, 95, 'IN STATION, turning with her', 'go')]),
     ('Catapults', [(0, 5, 'SECURED', 'lo'), (5, 20, 'LAUNCHING', 'go'), (20, 95, 'SECURED', 'lo')]), ('Landing area', [(0, 20, 'CLOSED', 'lo'), (20, 25, 'FOUL', 'warn'), (25, 45, 'READY, FOUL by turns', 'go'), (45, 95, 'CLOSED', 'lo')]),
     ('Cold jets', [(0, 20, 'STANDING aft', 'lo'), (20, 25, 'TOWED', 'warn'), (25, 45, 'STANDING on the bow', 'lo'), (45, 51, 'TOWED', 'warn'), (51, 95, 'STANDING aft', 'lo')]),
     ('Jets out', [(0, 5, 'LISTED', 'lo'), (5, 20, 'LAUNCHED one by one', 'go'), (20, 32, 'ON TOP, KILO', 'mid'), (32, 95, 'with FACSFAC', 'lo')]),
     ('Jets back', [(0, 6, 'CHECKED IN', 'lo'), (6, 17, 'ASSIGNED, ESTABLISHED', 'mid'), (17, 45, 'COMMENCED, ABOARD from minute 25', 'key')])]
    H = 34; o = ''
    for i, (name, bars) in enumerate(lanes):
        y = 34 + i * H; o += f'<text class="lane" x="0" y="{y + 17}">{name}</text>'
        for a, b, t, c in bars:
            w = x(b) - x(a); fit = len(t) * 7 < w - 4
            o += f'<rect class="b {c}" x="{x(a):.1f}" y="{y}" width="{w - 2:.1f}" height="24" rx="3"><title>{t}, minute {a} to {b}</title></rect>' + (f'<text class="bt" x="{x(a) + w / 2 - 1:.1f}" y="{y + 16}">{t}</text>' if fit else '')
    end = 34 + len(lanes) * H
    ticks = ''.join(f'<path class="ax" d="M{x(t):.1f} 24V{end}"/><text class="tick" x="{x(t):.1f}" y="17">{t}</text>' for t in range(0, 91, 10))
    marks = f'<path class="hold" d="M{x(17):.1f} {end + 8}H{x(45) - 2:.1f}"/><text class="note" x="{x(31):.1f}" y="{end + 25}">jets on the approach hold the ship</text><path class="turn" d="M{x(45):.1f} 24V{end + 8}"/><text class="note" x="{x(45) + 6:.1f}" y="{end + 13}" style="text-anchor:start">she may turn</text>'
    return f'<svg viewBox="0 0 {X0 + W + 4} {end + 32}" class="time" role="img" aria-label="One cycle, minute by minute">{ticks}{o}{marks}</svg>'

e = html.escape
rules = ''.join(f'<tr><th scope="row">{i}</th><td>{r[0]}</td><td><span class="act a{r[1].split()[0]}">{r[1]}</span></td><td class="lk">{" ".join(f"<a href=#m{k}>{k}</a>" for k in r[2].split(", "))}</td><td>{r[3]}</td></tr>' for i, r in enumerate(RULES, 1))
trouble = ''.join(f'<section><h3>{t}</h3><ol>{"".join(f"<li>{s}</li>" for s in l)}</ol></section>' for t, l in TROUBLE)
reuse = ''.join(f'<tr><td>{a}</td><td>{b}</td><td>{c}</td></tr>' for a, b, c in REUSE)
groups = [('The ship', 'WHCSF'), ('The deck', 'DYKLN'), ('Moving jets', 'JBPXE'), ('An aircraft at the ship', 'ORGT'), ('The flight record', 'U'), ('The pilot of the tanker', 'V')]; by = {m['id']: m for m in MACHINES}
nav = ''.join(f'<li><span>{g}</span>' + ''.join(f'<a href="#m{k}">{by[k]["name"]}</a>' for k in ids) + '</li>' for g, ids in groups)
body = ''.join(f'<h2 id="{g.split()[1]}">{g}</h2>' + ''.join(section(by[k]) for k in ids) for g, ids in groups)
events = ''.join(f'<tr id="{a}"><th scope="row">{a}</th><td class="ch">{b}</td><td>{c}</td><td>{d}</td></tr>' for a, b, c, d in EVENTS)
page = (HERE / 'page.html').read_text()
for k, v in dict(EVENTS=events, NAV=nav, OVER=dot(OVER, 'How the parts affect each other'), THREE=dot(THREE, 'Aircraft, flight record, tanker'), TIME=timeline(), RULES=rules, MACHINES=body, HANDS=dot(HANDS, 'Who hands a jet to whom'), TROUBLE=trouble, REUSE=reuse).items(): page = page.replace(f'<!--{k}-->', v)
(HERE / 'index.html').write_text(page)
# every transition names known states, and every state is reached
for m in MACHINES:
    for r in m['rows']: assert (not r[1] or r[1] in m['states']) and r[2] in m['states'], r
    reached = {r[2] for r in m['rows']} | {m['start']} | ({'CASE I'} if m['id'] == 'K' else set()); assert set(m['states']) <= reached, (m['id'], set(m['states']) - reached)
print(len(MACHINES), 'machines,', sum(len(m['rows']) for m in MACHINES), 'transitions,', len(page) // 1024, 'KB')
