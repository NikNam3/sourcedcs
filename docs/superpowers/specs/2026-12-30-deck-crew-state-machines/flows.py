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
  ('wait', until, (whose, look), next)   whose 'claim' is the room on the board
  ('end',)
Every wait for a pilot, and every signal to one, has a limit behind it: (after how long, step). That his jet is gone needs no arrow: it ends each job for him (Q13).
'All' or 'both' in front of who: each of them the same, over when the last is done. A look is a state of that thing, or 'value: what it must be'.
check() fails on an arrow to nowhere, a state nobody can bring about, a step nobody reaches, a flow that never ends or that calls itself."""
from board import between

THINGS = 'HCOW' # what can be worked on
ACTIONS = [ # action, blanks, who carries it out, over when, instead of
 ('go to', 'who, where', 'M', ('M', 'THERE'), 'go to, go home, take post, pull to, carry to'),
 ('work on', 'who, thing, new state', 'P', None, 'hook on, unhook, connect, disconnect, take off, put on, pick up, plug in, unplug, put away, load'),
 ('signal', 'who, pilot, what', 'I', ('I', 'NO SIGN'), 'guide'),
 ('assign', 'catapult, jet or none', 'Y', None, 'which jet DCS\u2019s own crew works for'),
 ('hand over', 'who, to DCS or back', 'P', ('P', 'WITH DCS'), 'who commands DCS\u2019s own crew'),
]
FLOWS = [
 dict(id='T', name='Tow', goal='410 to elevator 2', start='bar', nodes={
  'bar': ('call', 'BAR', 'tractor, type of the jet', 'beside'),
  'beside': ('go', 'all walkers', 'beside the tractor', 'toJet'),
  'toJet': ('go', 'tractor', 'nose of the jet', 'connect'),
  'connect': ('work', 'bar man', 'H', 'CONNECTED', 'tips'),
  'tips': ('go', 'all walkers', 'nose and wing tips of the jet', 'way'),
  'way': ('wait', 'the way is free', ('claim', ''), 'chocksOff'),
  'chocksOff': ('work', 'chock man', 'C', 'OFF', 'again'),
  'again': ('go', 'all walkers', 'nose and wing tips of the jet', 'pull'),
  'pull': ('go', 'tractor', 'new place of the jet', 'secure'),
  'secure': ('call', 'SAFE', 'the jet', 'end'),
  'end': ('end',)}),
 dict(id='U', name='Fuelling', goal='304', note='Also for a jet with its engines running that is to go again. Then U4 looks at what that jet needs instead.', start='pick', nodes={
  'pick': ('work', 'hose man', 'O', 'CARRIED', 'toJet'),
  'toJet': ('go', 'hose man', 'fuel port of the jet', 'plug'),
  'plug': ('work', 'hose man', 'O', 'CONNECTED', 'isFull'),
  'isFull': ('wait', 'the jet is full', ('J', 'what it needs: no fuel'), 'back'),
  'back': ('call', 'HOSE', 'the hose', 'end'),
  'end': ('end',)}),
 dict(id='L', name='Arming', goal='304', start='toJet', nodes={
  'toJet': ('go', 'cart', 'beside the jet', 'load'),
  'load': ('work', 'both loaders', 'W', 'ON THE JET', 'home'),
  'home': ('go', 'cart', 'its place at the starboard edge', 'end'),
  'end': ('end',)}),
 dict(id='G', name='Guiding a pilot', goal='a player to catapult 1', note='One job for each pilot, however many directors he passes. Each director is a post in that job, for one stretch of the way. Two are out at a time: the one he looks at and the next. Who has been passed is RELEASED at once and may guide another pilot. He begins when the plane captain hands the pilot over. It also opens for a pilot who rolls without having been sent: then the nearest in yellow stops him. If he does not react the directors go, and come again when he rolls.', start='isSent', nodes={
  'isSent': ('ask', 'Has he been sent somewhere?', ('Z', 'SENT'), 'hasWay', 'before'),
  'before': ('go', 'this director', 'before him, where he sees him', 'stop'),
  'stop': ('signal', 'this director', 'stop', 'end', ('2 min', 'end')),
  'hasWay': ('wait', 'there is a way for him from where he is', ('claim', ''), 'post'),
  'post': ('go', 'this director and the next', 'their stretches of that way', 'isFree'),
  'isFree': ('wait', 'his chocks are off', ('C', 'OFF'), 'guide'),
  'guide': ('signal', 'this director', 'the way over his stretch', 'onCat', ('2 min standing', 'end')),
  'onCat': ('ask', 'Is he on his catapult?', ('A', 'ON CATAPULT'), 'end', 'parked'),
  'parked': ('ask', 'Is he at his parking place, or his clearance taken back?', ('Z', 'NONE'), 'end', 'onWay'),
  'onWay': ('ask', 'Is he still on his way?', ('Z', 'still coming: yes'), 'post', 'hasWay'),
  'end': ('end',)}),
 dict(id='N', name='Sending a jet off', goal='a player on spot 12', note='The plane captain, in brown, has one jet and stays with it until he hands it to the first director. No salute here: the pilot gives a thumbs up. He salutes once, on the catapult. If he takes long the plane captain goes, and one comes again when he starts an engine or gives his thumbs up.', start='nose', nodes={
  'nose': ('go', 'plane captain', 'before the nose, where the pilot sees him', 'isCold'),
  'isCold': ('ask', 'Are his engines still off?', ('A', 'COLD'), 'isClear', 'isSent'),
  'isClear': ('wait', 'nobody is before the intakes or behind him', ('claim', ''), 'begin'),
  'begin': ('signal', 'plane captain', 'start engines', 'isSent', ('2 min', 'isSent')),
  'isSent': ('wait', 'he gave his thumbs up and is sent to a catapult', ('Z', 'SENT'), 'chocks', ('5 min without a thumbs up', 'end')),
  'chocks': ('work', 'chock man', 'C', 'OFF', 'pass'),
  'pass': ('signal', 'plane captain', 'over to the director', 'end'),
  'end': ('end',)}),
 dict(id='V', name='Receiving a jet', goal='a player back on spot 5', note='Opens when a jet has landed, so that somebody waits at its parking place. HANDLER says whether it stays or goes again. If he stops somewhere else, that is his place now and the job opens again there. While his engines run nobody goes near him but the chock man.', start='place', nodes={
  'place': ('go', 'plane captain and chock man', 'beside his parking place', 'isThere'),
  'isThere': ('wait', 'he stands at his parking place', ('Z', 'NONE'), 'chocks', ('5 min', 'end')),
  'chocks': ('work', 'chock man', 'C', 'ON', 'goesAgain'),
  'goesAgain': ('ask', 'Does he go again?', ('Z', 'after parking: goes again'), 'end', 'cut'),
  'cut': ('signal', 'plane captain', 'cut engines', 'end', ('5 min', 'end')),
  'end': ('end',)}),
 dict(id='S', name='Launch crew', goal='catapult 1', note='DCS launches, we do not. We bring its six people to their stations, tell DCS which jet they have, allow them to work and keep our hands off. DCS guides the pilot onto the catapult, readies him, launches him, sends its people home and lets go of the jet. So once for each jet. Tried in DCS on 30 December with an AI Hornet; for a player DCS most likely assigns his jet itself, then S4 is over at once. Not tried yet: a player who never saluted DCS at his parking place.', start='stations', nodes={
  'stations': ('go', 'all six', 'their own stations at the catapult', 'isOn'),
  'isOn': ('ask', 'Is the catapult still LAUNCHING?', ('Y', 'LAUNCHING'), 'isComing', 'end'),
  'isComing': ('ask', 'Is a jet sent to it, and its way free?', ('Z', 'SENT'), 'assign', 'isOn'),
  'assign': ('assign', 'crew of the catapult', 'the jet', 'give'),
  'give': ('hand', 'all six', 'to DCS', 'isGone'),
  'isGone': ('ask', 'Has DCS let go of the jet?', ('Y', 'jet of its crew: none'), 'home', 'isLost'),
  'isLost': ('ask', 'Is it no longer coming to this catapult?', ('Z', 'still coming: no'), 'take', 'isGone'),
  'take': ('assign', 'crew of the catapult', 'no jet', 'back'),
  'home': ('wait', 'all six stand at their stations again', ('M', 'THERE'), 'back'),
  'back': ('hand', 'all six', 'back to us', 'stations'),
  'end': ('end',)}),
 dict(id='R', name='Landing crew', goal='the ship', note='Those who are needed while jets land. One in yellow watches at the foul line that nobody walks into the landing area. Two hook runners go to each jet that has landed and see that the wire is off its hook. Two LSOs stand on their platform. DCS does the wires and the LSO\u2019s voice; on the server it has no people of its own for this, so they come from catapults that do not launch.', start='isClosed', nodes={
  'isClosed': ('ask', 'Is the landing area closed?', ('D', 'CLOSED'), 'end', 'inWires'),
  'inWires': ('ask', 'Is a jet in the wires?', ('A', 'IN THE WIRES'), 'stands', 'isClosed'),
  'stands': ('wait', 'he stands still', ('A', 'speed: 0'), 'toHook', ('2 min', 'isClosed')),
  'toHook': ('go', 'both hook runners', 'at his hook', 'isPast'),
  'isPast': ('wait', 'he rolls out of the wires', ('A', 'ROLLING'), 'outside', ('2 min', 'outside')),
  'outside': ('go', 'both hook runners', 'outside the foul line', 'isClosed'),
  'end': ('end',)}),
 dict(id='BAR', name='Fetch bar', goal='tractor 2, type FA-18C', small='called by Tow', start='hasBar', nodes={
  'hasBar': ('ask', 'Is a tow bar on the tractor?', ('H', 'ON THE TRACTOR'), 'isRight', 'toRack'),
  'isRight': ('ask', 'Is it for this aircraft type?', ('H', 'aircraft type: that of the jet'), 'end', 'withBar'),
  'withBar': ('go', 'tractor', 'bar rack by the island', 'unhook'),
  'unhook': ('work', 'bar man', 'H', 'STOWED', 'toRack'),
  'toRack': ('go', 'tractor', 'bar rack by the island', 'hook'),
  'hook': ('work', 'bar man', 'H', 'ON THE TRACTOR', 'end'),
  'end': ('end',)}),
 dict(id='SAFE', name='Secure the jet', goal='410', small='called by Tow, and when a tow is broken off', start='isLoose', nodes={
  'isLoose': ('ask', 'Are its chocks off?', ('C', 'OFF'), 'on', 'hasBar'),
  'on': ('work', 'chock man', 'C', 'ON', 'hasBar'),
  'hasBar': ('ask', 'Is a tow bar connected?', ('H', 'CONNECTED'), 'barOff', 'end'),
  'barOff': ('work', 'bar man', 'H', 'ON THE TRACTOR', 'end'),
  'end': ('end',)}),
 dict(id='HOSE', name='Put the hose away', goal='station 1', small='called by Fuelling, and when a fuelling is broken off', start='isIn', nodes={
  'isIn': ('ask', 'Is it connected?', ('O', 'CONNECTED'), 'out', 'edge'),
  'out': ('work', 'hose man', 'O', 'CARRIED', 'edge'),
  'edge': ('go', 'hose man', 'fuel station at the deck edge', 'stow'),
  'stow': ('work', 'hose man', 'O', 'STOWED', 'end'),
  'end': ('end',)}),
]
NAME = {f['id']: f['name'] for f in FLOWS}; THING = {'H': 'tow bar', 'C': 'chocks', 'O': 'hose', 'W': 'weapons'}
DYNAMIC = {'beside the tractor', 'nose and wing tips of the jet'} # places at a thing that moves while he is there; every other place gets a static route
DOES = {'go': 'M', 'work': 'P', 'signal': 'I', 'hand': 'P', 'assign': 'Y'}
def limit(v): return v[-1] if v[0] in ('wait', 'signal') and isinstance(v[-1], tuple) else None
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
            assert s is None or (s[0] == 'claim' and 'room' in between('M', 'Q')) or ((s[1] in states[s[0]] or s[1].split(':')[0] in values[s[0]]) and between(s[0], 'Q')), ('not on the board', f['id'], k, s)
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
