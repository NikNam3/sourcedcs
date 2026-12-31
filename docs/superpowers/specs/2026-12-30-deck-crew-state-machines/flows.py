"""What a job does while it is WORKING: one control flow graph for each kind, and small flows that others call. The job holds the step it is at in each flow it is in, nothing else.
Five actions, each a call with its blanks filled in:
  ('go', who, where, next)              by a static route, or 'go along' by a dynamic one to a place at a moving thing (DYNAMIC); over when his movement says THERE. What hangs on him comes along; beside a moving thing he then stays with it
  ('work', who, thing, new state, next)  he goes to the thing himself; over when the thing says that state
  ('hand', who, 'to DCS' | 'back to us', next)   DCS's own catapult crew; over when he is WITH DCS or AT POST
  ('assign', whose crew, 'the jet' | 'no jet', next)   which jet DCS's catapult crew works for; over when DCS says so, at once if it does already
  ('signal', who, what, next)            who signs to a pilot, and what; over when his sign says NO SIGN
and between them:
  ('call', flow, with what, next)        that flow from its start to its end, then on
  ('ask', question, (whose, look), yes, no)   answered at once
  ('wait', until, (whose, look), next)   whose 'claim' is the ground given on the board
  ('end',)
Every wait for a pilot, and every signal to one, has a limit behind it: (after how long, step). That his jet is gone needs no arrow: it ends each job for him (Q13).
'All' or 'both' in front of who: each of them the same, over when the last is done. A look is a state of that thing, or 'value: what it must be'.
check() fails on an arrow to nowhere, a state nobody can bring about, a step nobody reaches, a flow that never ends or that calls itself."""
import json
from pathlib import Path
from board import between

THINGS = 'HCOW' # what can be worked on
ACTIONS = [ # action, blanks, who carries it out, over when, instead of
 ('go to', 'who, where', 'M', ('M', 'THERE'), 'go to, go home, take post, pull to, carry to'),
 ('work on', 'who, thing, new state', 'P', None, 'hook on, unhook, connect, disconnect, take off, put on, pick up, plug in, unplug, put away, load'),
 ('signal', 'who, pilot, what', 'I', ('I', 'NO SIGN'), 'guide'),
 ('assign', 'catapult, jet or none', 'Y', None, 'which jet DCS\u2019s own crew works for'),
 ('hand over', 'who, to DCS or back', 'P', ('P', 'WITH DCS'), 'who commands DCS\u2019s own crew'),
]
KEYS = {'go': ['who', 'where'], 'work': ['who', 'thing', 'state'], 'hand': ['who', 'to'], 'assign': ['who', 'jet'], 'signal': ['who', 'what'], 'call': ['flow', 'with']}
def read(s):
    """A step as the drawing has it, out of the file the code runs."""
    act = s['act']; look = (s['look']['of'], s['look']['is']) if 'look' in s else None
    if act == 'end': return ('end',)
    if act == 'ask': return ('ask', s['question'], look, s['yes'], s['no'])
    head = ('wait', s['until'], look) if act == 'wait' else (act, *(s[k] for k in KEYS[act]))
    return (*head, s['next'], *([(s['late']['label'], s['late']['next'])] if 'late' in s else []))
CODE = Path(__file__).resolve().parents[4] / 'crc-sync/src/flight/ship/deck/crew/flows.json'
PLANNED = {f['id']: f for f in json.loads((Path(__file__).parent / 'flows-planned.json').read_text())} # agreed, not in the code yet: they stand in for the code's until they are, then this file goes
_code = json.loads(CODE.read_text()); _all = [PLANNED.get(f['id'], f) for f in _code] + [f for k, f in PLANNED.items() if k not in {c['id'] for c in _code}]
FLOWS = [{**f, 'isPlanned': f['id'] in PLANNED, 'nodes': {k: read(v) for k, v in f['steps'].items()}} for f in _all]
NAME = {f['id']: f['name'] for f in FLOWS}; THING = {'H': 'tow bar', 'C': 'chocks', 'O': 'hose', 'W': 'weapons'}
DYNAMIC = {'beside the tractor', 'nose and wing tips of the jet', 'beside the main wheels and ahead of the jet'} # places at a thing that moves while he is there; every other place gets a static route
DOES = {'go': 'M', 'work': 'P', 'signal': 'I', 'hand': 'P', 'assign': 'Y'}
def limit(v): return v[-1] if v[0] in ('wait', 'signal', 'go') and isinstance(v[-1], tuple) else None
def arrows(v): return [('', v[-2]), (f'after {v[-1][0]}', v[-1][1])] if limit(v) else [] if v[0] == 'end' else [('yes', v[3]), ('no', v[4])] if v[0] == 'ask' else [('', v[-1])]
def seen(v):
    """(whose, state) the step looks at, or None."""
    return {'go': ('M', 'THERE'), 'assign': ('Y', f'jet of its crew: {v[2]}' if v[0] == 'assign' else ''), 'signal': ('I', 'NO SIGN'), 'hand': ('P', 'WITH DCS' if v[0] == 'hand' and v[2] == 'to DCS' else 'AT POST')}.get(v[0]) or ((v[2], v[3]) if v[0] == 'work' else v[2] if v[0] in ('ask', 'wait') else None)
SHORT = {'over to the director'} # signs that end by themselves
def actor(v): return DOES.get(v[0])
def who(v): return v[1] if v[0] in DOES else {'ask': 'question', 'wait': 'wait', 'call': 'flow', 'end': 'END'}[v[0]]
def words(v): return {'go': lambda: f'{"go along" if v[2] in DYNAMIC else "go to"}: {v[2]}', 'work': lambda: f'work on: {THING[v[2]]}, {v[3]}', 'hand': lambda: f'hand over: {v[2]}', 'assign': lambda: f'assign: {v[2]}', 'signal': lambda: f'signal: {v[2]}', 'call': lambda: f'{NAME[v[1]]} ({v[2]})', 'ask': lambda: v[1], 'wait': lambda: f'until {v[1]}', 'end': lambda: ''}[v[0]]()
def numbered(flow):
    """{ step: 'T1' … } in the order they are written."""
    return {k: ('end' if v[0] == 'end' else f'{flow["id"]}{i}') for i, (k, v) in enumerate(flow['nodes'].items(), 1)}
def check(states, values):
    for f in FLOWS:
        nodes = f['nodes']
        for k, v in nodes.items():
            assert all(n in nodes for _, n in arrows(v)), ('arrow to nowhere', f['id'], k)
            s = seen(v)
            assert s is None or (s[0] == 'claim' and 'given' in between('X', 'Q')) or ((s[1] in states[s[0]] or s[1].split(':')[0] in values[s[0]]) and between(s[0], 'Q')), ('not on the board', f['id'], k, s)
            assert actor(v) is None or (v[1] and between('Q', actor(v))), ('nobody named', f['id'], k)
            assert limit(v) or not (v[0] == 'wait' and s[0] in 'AZ' or v[0] == 'signal' and v[2] not in SHORT), ('waits for a pilot without a limit', f['id'], k)
            assert v[0] != 'work' or (v[2] in THINGS and not v[3].startswith('BEING')), ('cannot be worked on', f['id'], k)
            assert v[0] != 'call' or v[1] in NAME, ('no such flow', f['id'], k)
        got, todo = set(), [f['start']]
        while todo:
            k = todo.pop()
            if k not in got: got.add(k); todo += [n for _, n in arrows(nodes[k])]
        assert got == set(nodes), ('never reached', f['id'], set(nodes) - got)
        ends = {k for k, v in nodes.items() if v[0] == 'end'}
        while True:
            more = {k for k, v in nodes.items() if any(n in ends for _, n in arrows(v))} - ends
            if not more: break
            ends |= more
        assert ends == set(nodes), ('never comes to an end', f['id'], set(nodes) - ends)
    calls = {f['id']: {v[1] for v in f['nodes'].values() if v[0] == 'call'} for f in FLOWS}
    while calls: # take away the flows that call nobody who is left
        free = [k for k, c in calls.items() if not c & set(calls)]; assert free, ('they call each other', calls)
        for k in free: del calls[k]
