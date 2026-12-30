"""What a job does while it is WORKING: one control flow graph for each kind. The job holds the node it is at, nothing else.
A node is one of
  ('do', task, object, next, who)          one task out of TASKS for one post of the job ('all', 'both': each of them the same, over when the last is done); over when the thing says TASKS' state
  ('ask', question, (whose, look), yes, no)   one look at the board, answered at once
  ('wait', until, (whose, look), next)     stays until the board says so; whose 'claim' is the room on the board
  ('end',)
A look is a state of that thing, or 'value: what it must be' with one of its values.
check() fails on a node with an unknown task, an arrow to nowhere, a node nobody reaches or one that never comes to an end."""
from board import between

TASKS = { # task: (who does it, whose state ends it, that state). When a thing allows it stands in the thing's own machine
 'go to': ('K', 'K', 'THERE'), 'go home': ('K', 'K', 'PARKED'), 'pull to': ('K', 'K', 'THERE'),
 'take post': ('P', 'P', 'AT POST'),
 'hook on': ('P', 'H', 'ON THE TRACTOR'), 'unhook': ('P', 'H', 'STOWED'), 'connect': ('P', 'H', 'CONNECTED'), 'disconnect': ('P', 'H', 'ON THE TRACTOR'),
 'take off': ('P', 'C', 'OFF'), 'put on': ('P', 'C', 'ON'),
 'pick up': ('P', 'O', 'CARRIED'), 'carry to': ('P', 'O', 'AT THE JET'), 'plug in': ('P', 'O', 'CONNECTED'), 'unplug': ('P', 'O', 'CARRIED'), 'put away': ('P', 'O', 'STOWED'),
 'load': ('P', 'W', 'ON THE JET'),
 'guide': ('P', 'I', 'NO SIGN'), 'make ready': ('P', 'I', 'NO SIGN'),
}
FLOWS = [
 dict(id='T', name='Tow', goal='410 to elevator 2', start='hasBar', nodes={
  'hasBar': ('ask', 'Is a tow bar on the tractor?', ('H', 'ON THE TRACTOR'), 'isRight', 'toBar'),
  'isRight': ('ask', 'Is it for this aircraft type?', ('H', 'aircraft type: that of the jet'), 'beside', 'toRack'),
  'toRack': ('do', 'go to', 'bar rack by the island, with the wrong bar', 'unhook', 'tractor'),
  'unhook': ('do', 'unhook', 'wrong bar, into the rack', 'toBar', 'bar man'),
  'toBar': ('do', 'go to', 'bar rack by the island', 'hook', 'tractor'),
  'hook': ('do', 'hook on', 'right bar, from the rack', 'beside', 'bar man'),
  'beside': ('do', 'take post', 'beside the tractor', 'toJet', 'all walkers'),
  'toJet': ('do', 'go to', 'nose of the jet', 'connect', 'tractor'),
  'connect': ('do', 'connect', 'tow bar to the jet', 'tips', 'bar man'),
  'tips': ('do', 'take post', 'nose and wing tips', 'way', 'all walkers'),
  'way': ('wait', 'the way is free', ('claim', ''), 'chocksOff'),
  'chocksOff': ('do', 'take off', 'chocks', 'again', 'chock man'),
  'again': ('do', 'take post', 'nose and wing tips', 'pull', 'all walkers'),
  'pull': ('do', 'pull to', 'new place of the jet', 'chocksOn', 'tractor'),
  'chocksOn': ('do', 'put on', 'chocks', 'barOff', 'chock man'),
  'barOff': ('do', 'disconnect', 'tow bar from the jet', 'end', 'bar man'),
  'end': ('end',)}),
 dict(id='U', name='Fuelling', goal='304', start='pick', nodes={
  'pick': ('do', 'pick up', 'hose', 'carry', 'hose man'),
  'carry': ('do', 'carry to', 'hose to the jet', 'plug', 'hose man'),
  'plug': ('do', 'plug in', 'hose', 'isFull', 'hose man'),
  'isFull': ('wait', 'the jet is full', ('J', 'what it needs: no fuel'), 'unplug'),
  'unplug': ('do', 'unplug', 'hose', 'back', 'hose man'),
  'back': ('do', 'put away', 'hose', 'end', 'hose man'),
  'end': ('end',)}),
 dict(id='L', name='Arming', goal='304', start='toJet', nodes={
  'toJet': ('do', 'go to', 'the jet', 'load', 'cart'),
  'load': ('do', 'load', 'weapons', 'home', 'both loaders'),
  'home': ('do', 'go home', 'starboard edge', 'end', 'cart'),
  'end': ('end',)}),
 dict(id='G', name='Guiding a pilot', goal='a player to catapult 1', start='hasWay', nodes={
  'hasWay': ('wait', 'there is a way for him from where he is', ('claim', ''), 'post'),
  'post': ('do', 'take post', 'his stretch', 'guide', 'next director'),
  'guide': ('do', 'guide', 'the pilot over his stretch', 'onCat', 'that director'),
  'onCat': ('ask', 'Is he on his catapult?', ('A', 'ON CATAPULT'), 'end', 'parked'),
  'parked': ('ask', 'Does he stand on his parking place?', ('A', 'STOPPED'), 'end', 'onWay'),
  'onWay': ('ask', 'Is he still on his way?', ('A', 'LED'), 'post', 'hasWay'),
  'end': ('end',)}),
 dict(id='S', name='Launch crew', goal='catapult 1', start='isOpen', nodes={
  'isOpen': ('ask', 'Is the catapult still LAUNCHING?', ('Y', 'LAUNCHING'), 'isOn', 'end'),
  'isOn': ('ask', 'Is a jet on it?', ('A', 'ON CATAPULT'), 'ready', 'isOpen'),
  'ready': ('do', 'make ready', 'wings and launch bar', 'clear', 'director'),
  'clear': ('do', 'take post', 'outside wing and exhaust', 'isOff', 'all six'),
  'isOff': ('ask', 'Is he airborne?', ('A', 'AIRBORNE'), 'down', 'isStill'),
  'isStill': ('ask', 'Is he still on the catapult?', ('A', 'ON CATAPULT'), 'isOff', 'down'),
  'down': ('wait', 'the deflector is down', ('F', 'DOWN'), 'stations'),
  'stations': ('do', 'take post', 'stations at the catapult', 'isOpen', 'all six'),
  'end': ('end',)}),
 dict(id='R', name='Recovery watch', goal='the ship', start='isClosed', nodes={
  'isClosed': ('ask', 'Is the landing area closed?', ('D', 'CLOSED'), 'end', 'inWires'),
  'inWires': ('ask', 'Is a jet in the wires?', ('A', 'IN THE WIRES'), 'stands', 'isClosed'),
  'stands': ('wait', 'he stands still', ('A', 'speed: 0'), 'toHook'),
  'toHook': ('do', 'take post', 'at his hook', 'isPast', 'both hook runners'),
  'isPast': ('wait', 'he is past the foul line', ('A', 'LED'), 'outside'),
  'outside': ('do', 'take post', 'outside the foul line', 'isClosed', 'both hook runners'),
  'end': ('end',)}),
]
WHO = {'K': 'vehicle', 'P': 'crewman'}
def arrows(node): return {'do': lambda: [('', node[3])], 'wait': lambda: [('', node[3])], 'ask': lambda: [('yes', node[3]), ('no', node[4])], 'end': lambda: []}[node[0]]()
def seen(node):
    """(whose, state) the node looks at, or None."""
    return TASKS[node[1]][1:] if node[0] == 'do' else node[2] if node[0] in ('ask', 'wait') else None
def actor(node): return TASKS[node[1]][0] if node[0] == 'do' else None
def words(node): return {'do': lambda: f'{node[1]}: {node[2]}', 'ask': lambda: node[1], 'wait': lambda: f'until {node[1]}', 'end': lambda: 'end'}[node[0]]()
def numbered(flow):
    """{ node id: 'T1' … } in the order they are written."""
    return {k: ('end' if v[0] == 'end' else f'{flow["id"]}{i}') for i, (k, v) in enumerate(flow['nodes'].items(), 1)}
def check(states, values):
    for f in FLOWS:
        nodes = f['nodes']
        for k, v in nodes.items():
            assert all(n in nodes for _, n in arrows(v)), ('arrow to nowhere', f['id'], k)
            s = seen(v)
            assert s is None or (s[0] == 'claim' and 'room' in between('M', 'Q')) or ((s[1] in states[s[0]] or s[1].split(':')[0] in values[s[0]]) and between(s[0], 'Q')), ('not on the board', f['id'], k, s)
            assert v[0] != 'do' or (len(v) == 5 and between('Q', actor(v))), ('nobody named', f['id'], k)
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
