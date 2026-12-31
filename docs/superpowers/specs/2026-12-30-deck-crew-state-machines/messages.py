"""PROPOSAL, not agreed: what planner, scheduler and deck traffic write on the board for each other. Writes messages.html. python3 -B messages.py"""
import html, textwrap
from pathlib import Path
P, S, T = '#7a3e9d', '#1f6feb', '#b4540a'
WHO = {'Planner': P, 'Scheduler': S, 'Deck traffic': T}
ENTRIES = [
 ('new', 'Tug jobs', 'Planner', 'Scheduler, Deck traffic', 'for each tug: the running job and the next one, and who goes first where two cross. The next one may be changed until it starts'),
 ('new', 'Ground wanted', 'Movement (tug, cart, person)', 'Deck traffic', 'who, his whole route, where he is now'),
 ('new', 'Ground given', 'Deck traffic', 'Movement, Scheduler, Planner', 'go as far as this metre of your route, then wait, and for whom'),
 ('new', 'Clear this spot', 'Deck traffic', 'Scheduler', 'who has to move, and to where'),
 ('changed', 'Go to', 'Scheduler', 'Movement', 'now also "step aside": only the scheduler sends anybody anywhere'),
 ('changed', 'Movement', 'Movement', 'Deck traffic, Scheduler, Planner', 'how far he has come; STOPPED and why (emergency stop)'),
 ('changed', 'Job', 'Scheduler', 'Planner, all who work on it', 'its step, and how late it is'),
 ('gone', 'Go to, on his own', 'Crewman, Vehicle', '', 'nobody steps aside or drives home by himself any more'),
 ('gone', 'Deck that is in use', 'Movement', '', 'everybody took ground for himself; "Ground given" replaces it'),
]
CASES = [
 ('1  A tug always has its next job', ['Planner', 'Scheduler', 'Team B', 'Tug 1'], [
  (0, 1, 'Tug jobs: tug 1 tows 307, next 102'), (1, 3, 'Go to: tow 307'), (1, 2, 'Go to: jet 102, get it ready'), (0, 1, 'Tug jobs: next is 104, not 102', 'changed while it waits'), (1, 2, 'Go to: jet 104 instead'), (3, 1, 'Movement: 307 is there'), (1, 3, 'Go to: jet 104', 'its next job starts'), (0, 1, 'Tug jobs: next 110', 'filled up at once')]),
 ('2  Two tows cross', ['Planner', 'Deck traffic', 'Tug 1', 'Tug 3'], [
  (0, 1, 'Tug jobs: tug 3 before tug 1'), (3, 1, 'Ground wanted: 120 m to 102'), (1, 3, 'Ground given: all of it'), (2, 1, 'Ground wanted: 90 m to the bow'), (1, 2, 'Ground given: to 36 m, then tug 3'), (3, 1, 'Movement: has left the crossing'), (1, 2, 'Ground given: all of it', 'on time: comes before it has to stop')]),
 ('3  A man stands in the way', ['Scheduler', 'Deck traffic', 'Tug 1', 'Man'], [
  (2, 1, 'Ground wanted: 60 m to 307'), (1, 2, 'Ground given: to 20 m, then man'), (1, 0, 'Clear this spot: man, to here'), (0, 3, 'Go to: step aside'), (3, 1, 'Ground wanted: 3 m to the side'), (1, 3, 'Ground given: go'), (3, 1, 'Movement: he is clear'), (1, 2, 'Ground given: all of it')]),
 ('4  A player rolls without being sent', ['Planner', 'Scheduler', 'Deck traffic', 'Tug 1'], [
  (3, 2, 'Movement: STOPPED, player ahead', 'it stops by itself, at once'), (2, 3, 'Ground given: wait for player', 'his next metres count as taken'), (2, 1, 'Clear this spot: people near him'), (2, 0, 'Ground given: tug 1 waits', 'after 15 s'), (0, 1, 'Tug jobs: other next jobs', 'only what is still waiting'), (2, 3, 'Ground given: go', 'the player is by')]),
 ('5  A controller sends a player to catapult 2', ['Controller', 'Deck traffic', 'Scheduler', 'Planner'], [
  (0, 1, 'Orders: 302 to catapult 2'), (1, 3, 'Ground given: his way, kept free', 'before he rolls'), (1, 2, 'Clear this spot: people on his way'), (3, 2, 'Tug jobs: tows that stay clear of it'), (1, 3, 'Ground given: way free again', 'he is on the catapult, or drives elsewhere')]),
 ('6  He stops on a place that is planned for 104', ['Planner', 'Scheduler', 'Deck traffic', 'Tug 1'], [
  (2, 0, 'Ground given: taken by player'), (2, 3, 'Ground given: wait for player', 'tug 1 has 104 on its bar'), (0, 1, 'Tug jobs: 104 to another place', 'after 1 min he counts as parked'), (1, 3, 'Go to: the new place'), (3, 2, 'Ground wanted: 45 m to it'), (2, 3, 'Ground given: all of it')]),
]
JOBS = [ # priority, job, who, what he does first when a higher one needs his ground
 (1, 'Crash on deck', 'crash crew of four', 'nobody is higher'),
 (2, 'Launch crew', 'shooter, director, two white, two green', 'nothing, they stand clear of the jets\' way'),
 (2, 'Landing crew', 'foul line, hook runners, LSOs', 'nothing, they stand clear of the landing area'),
 (3, 'Guiding a pilot', 'one to four directors', 'goes to the side, the next director takes the pilot'),
 (4, 'Sending a jet off', 'plane captain, two chock men', 'chocks stay on or are put back on'),
 (4, 'Receiving a jet', 'plane captain, chock man', 'puts the chocks on first'),
 (4, 'Landing standby', 'tug 7 with its bar, two chock men', 'drives to the side'),
 (5, 'Tow, with the jet on the bar', 'tug, director, two chock men', 'stops, or rolls on until it is clear'),
 (5, 'Wing watchers', 'two at the wing tips of a tow', 'go with their tow'),
 (5, 'Elevator crew', 'director, operator', 'the elevator finishes its ride'),
 (6, 'Tow, before the jet is on the bar', 'tug on its way, team on its way', 'stops, or goes to the side'),
 (6, 'Bar onto a jet', 'two chock men with a bar', 'roll the bar along with them'),
 (7, 'Fuelling', 'hose man, one at the jet', 'hose off the jet; goes on later with the rest'),
 (7, 'Arming', 'two loaders with the cart', 'weapons back on the cart, cart to the side'),
 (8, 'FOD walk', '16 to 40 people', 'the line stops and lets it pass'),
 (9, 'Break, talk, a look at something, lying chains, fetching something, at the rail, by the tug', 'whoever is free', 'nothing, goes at once'),
]
KNOWN = [
 ('What we know of him', 'where he was sent, and in which order the jets go', 'where he is, how fast, which way he points, engines on or off'),
 ('What is kept free', 'his whole way, before he rolls, and his next metres', 'his next metres; more the faster he is'),
 ('He sits in his jet and stands', 'nobody stops close in front of him once he was sent', 'nobody stops close in front of him: he may roll at any moment'),
 ('He does something else', 'his way is dropped at once; then as without a controller', 'expected: everybody near him stops, people clear the way, only the next jobs change'),
]
e = html.escape
def case(title, lanes, steps):
    w, gap, top, row = 640, 640 / len(lanes), 62, 50; h = top + row * len(steps) + 22; x = lambda i: gap * (i + .5)
    o = f'<svg viewBox="0 0 {w} {h}" role="img" aria-label="{e(title)}">'
    for i, n in enumerate(lanes):
        c = WHO.get(n, '#4b5560'); o += f'<line x1="{x(i)}" x2="{x(i)}" y1="40" y2="{h - 8}" stroke="{c}" stroke-width="1.5" stroke-dasharray="4 4"/><rect x="{x(i) - 64}" y="10" width="128" height="30" rx="7" fill="{c}"/><text x="{x(i)}" y="30" text-anchor="middle" fill="#fff" font-weight="700" font-size="14">{e(n)}</text>'
    for k, s in enumerate(steps):
        a, b, t = s[:3]; y = top + row * k + 26; c = WHO.get(lanes[a], '#4b5560'); d = 1 if b > a else -1; mid = max(130, min(w - 130, (x(a) + x(b)) / 2))
        o += f'<line x1="{x(a)}" y1="{y}" x2="{x(b) - 9 * d}" y2="{y}" stroke="{c}" stroke-width="2.5"/><path d="M{x(b)},{y}l{-11 * d},-6v12z" fill="{c}"/><text x="{mid}" y="{y - 10}" text-anchor="middle" class="m" font-size="13.5">{e(t)}</text>'
        if len(s) > 3: o += f'<text x="{mid}" y="{y + 15}" text-anchor="middle" class="m" font-size="12" fill="#5b6570" font-style="italic">{e(s[3])}</text>'
    return f'<section><h3>{e(title)}</h3>{o}</svg></section>'
tag = {'new': 'NEW', 'changed': 'CHANGED', 'gone': 'REMOVED'}
known = ''.join(f'<tr><td><b>{e(a)}</b></td><td>{e(b)}</td><td>{e(c)}</td></tr>' for a, b, c in KNOWN); order = ''.join(f'<tr class="{"" if i and JOBS[i - 1][0] == n else "first"}"><td><b class="n">{"" if i and JOBS[i - 1][0] == n else n}</b></td><td><b>{e(j)}</b></td><td>{e(w)}</td><td>{e(x)}</td></tr>' for i, (n, j, w, x) in enumerate(JOBS))
rows = ''.join(f'<tr class="{k}"><td><b class="t">{tag[k]}</b></td><td><b>{e(n)}</b></td><td>{e(w)}</td><td>{e(r) or "–"}</td><td>{e(x)}</td></tr>' for k, n, w, r, x in ENTRIES)
(Path(__file__).parent / 'messages.html').write_text(f'''<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Deck crew: who tells whom what (proposal)</title><style>
:root{{color-scheme:light}}body{{margin:0;padding:22px 28px 40px;background:#fff;color:#1b2329;font:15px/1.4 Arial,sans-serif}}h1{{margin:0 0 4px;font-size:24px}}h2{{margin:26px 0 8px;font-size:18px}}h3{{margin:0 0 6px;font-size:16px}}
.who{{display:grid;grid-template-columns:repeat(auto-fit,minmax(260px,1fr));gap:12px;margin-top:14px}}.who div{{border:2px solid;border-radius:10px;padding:10px 14px}}.who b{{font-size:17px}}
.scroll{{overflow-x:auto}}table{{border-collapse:collapse;width:100%;min-width:760px}}th,td{{text-align:left;padding:7px 10px;border-bottom:1px solid #d8dde2;vertical-align:top}}th{{font-size:13px;color:#5b6570}}.t{{font-size:11.5px;padding:2px 7px;border-radius:5px;background:#dff3e4;color:#14602b}}.changed .t{{background:#fff0c2;color:#6d4c00}}.gone .t{{background:#fbe0de;color:#8c1d18}}.gone td:nth-child(2){{text-decoration:line-through}}
ul{{margin:10px 0 0;padding-left:22px}}li{{padding:3px 0}}.jobs td{{border-bottom:0;padding:5px 10px}}.jobs .first td{{border-top:1px solid #aab3bb}}.n{{font-size:18px}}.never{{margin-top:12px;padding:10px 14px;border:2px solid #b3261e;border-radius:10px}}.cases{{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,560px),1fr));gap:18px}}section{{border:1px solid #d8dde2;border-radius:10px;padding:12px}}svg{{width:100%;height:auto;font-family:Arial,sans-serif}}.m{{paint-order:stroke;stroke:#fff;stroke-width:3px}}</style></head><body>
<h1>Who tells whom what</h1><div>Proposal. Everything goes over the deck board, as today.</div>
<div class="who"><div style="border-color:{P}"><b style="color:{P}">Planner</b><br>Which jet goes where, in which order, by which tug</div><div style="border-color:{S}"><b style="color:{S}">Scheduler</b><br>Who does it. The only one that sends anybody anywhere</div><div style="border-color:{T}"><b style="color:{T}">Deck traffic</b><br>Who may use which piece of deck now</div></div>
<h2>On the board</h2><div class="scroll"><table><tr><th></th><th>Entry</th><th>Written by</th><th>Read by</th><th>What it says</th></tr>{rows}</table></div>
<h2>Those we cannot stop: players, and aircraft DCS flies</h2><div>They never ask for ground and never wait for a "go". Everybody else makes room. A STOP sign is shown to them, but nothing depends on it.</div>
<div class="scroll"><table><tr><th></th><th>A controller is online</th><th>Nobody is online: plan for the dumbest possible pilot</th></tr>{known}</table></div>
<div class="never"><b>He may cost us time. He may never cause:</b> one of ours driving into him · a jet or tug that waits for ever · a respot that starts all over</div>
<h2>Priority of each job</h2><div>1 is the highest. It counts for ground and for people. Players are above all of it: they cannot be stopped.</div>
<div class="scroll"><table class="jobs"><tr><th></th><th>Job</th><th>Who</th><th>When a higher one needs his ground, he first</th></tr>{order}</table></div>
<ul><li><b>Same number:</b> two tows go in the planner's order. Else whoever is there first finishes his step.</li><li><b>Something a higher job waits for</b> gets that job's number: a bar for a jet that is to be towed now is a 5, not a 6.</li><li><b>Small tasks inside a job</b> (fetch a bar, put the hose away, secure the jet) have the number of their job.</li></ul>
<h2>Six situations, from top to bottom</h2><div class="cases">{''.join(case(*c) for c in CASES)}</div></body></html>''')
