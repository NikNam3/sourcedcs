"""The deck board: the only thing the machines know of each other. (id, part, what stands there, who writes it, who reads it), machines by their letter, B D Y E the carrier's own, X a person at a panel.
check() fails when a row of one machine needs another and no entry carries it, when a status has two writers; flows.py checks the jobs' flows."""
import re
PARTS = [('order', 'Orders', 'from the panels'), ('task', 'Tasks', 'what somebody is to do'), ('status', 'Status', 'each about itself'), ('claim', 'Claims', 'who has what')]
BOARD = [
 ('orders', 'order', 'tow, taxi, raise, launch, recover', 'X', 'QJDYBEFZ'),
 ('goTo', 'task', 'Go to: who, where', 'Q', 'M'),
 ('workOn', 'task', 'Work on: who, thing, new state', 'Q', 'P'),
 ('handOver', 'task', 'Hand over: who, to DCS or back', 'Q', 'P'),
 ('assign', 'task', 'Assign: catapult crew, jet or none', 'Q', 'Y'),
 ('signal', 'task', 'Signal: who, pilot, what', 'Q', 'I'),
 ('goOwn', 'task', 'Go to, on his own: step aside, go home', 'PK', 'M'),
 ('job', 'status', 'Job: kind, state, step of its flows', 'Q', 'PKHCOWJADFMZ'),
 ('crewman', 'status', 'Crewman: state, post, what he carries', 'P', 'QKHCOWMIA'),
 ('vehicle', 'status', 'Vehicle: state, who is with it', 'K', 'QPHWM'),
 ('towBar', 'status', 'Tow bar: on which jet, by hand, in which rack, tractor connected', 'H', 'QPKCMJAI'),
 ('chocks', 'status', 'Jet: its chocks, on or off', 'C', 'QPKHOWJMIA'),
 ('hose', 'status', 'Fuel hose: who has it, connected', 'O', 'QPWM'),
 ('weapons', 'status', 'Weapons: on the cart, on the jet', 'W', 'QPO'),
 ('sign', 'status', 'Sign', 'I', 'QPA'),
 ('coldJet', 'status', 'Cold jet: state, place, what it needs', 'J', 'QKHCOWMBE'),
 ('ownPower', 'status', 'Jet under its own power: where it is, engines, speed', 'A', 'QPIWMDFYCOZH'),
 ('clearance', 'status', 'Clearance: thumbs up, sent where, still coming', 'Z', 'QPIMFYCAO'),
 ('movement', 'status', 'Movement: where he is, there, no route', 'M', 'QPKHCOWJ'),
 ('landingArea', 'status', 'Landing area', 'D', 'QM'),
 ('catapult', 'status', 'Catapult, and which jet its crew has', 'Y', 'QPIAZ'),
 ('deflector', 'status', 'Deflector', 'F', 'QPMI'),
 ('elevator', 'status', 'Elevator', 'E', 'JMQ'),
 ('respot', 'status', 'Respot: where each jet belongs', 'B', 'QJ'),
 ('taken', 'claim', 'Who works for which job', 'Q', 'PKHCOWJ'),
 ('room', 'claim', 'Deck that is in use: routes and places', 'M', 'QCIEF'),
]
NAMES = {'X': 'HANDLER, PRIFLY', 'B': 'Respot', 'D': 'Landing area', 'Y': 'Catapult', 'E': 'Elevator'}
def between(writer, reader): return [e[0] for e in BOARD if writer in e[3] and reader in e[4]]
def needs(machines):
    """(row, writer, reader) for each row that names a row of another machine."""
    known = {r[0] for m in machines for r in m['rows']}; clean = lambda t: re.sub('<[^>]*>', '', t)
    for m in machines:
        for r in m['rows']:
            for text, isAfter in ((r[4] + ' ' + r[5], False), (r[6], True)):
                for n in re.findall(r'\b([A-Z]\d+)\b', clean(text)):
                    if n == 'E1': continue # the flight deck's page
                    assert n in known, ('no such row', r[0], n)
                    if n[0] != m['id']: yield (r[0], m['id'], n[0]) if isAfter else (r[0], n[0], m['id'])
def check(machines):
    for e in BOARD: assert e[1] != 'status' or len(e[3]) == 1, ('two write one status', e)
    lost = [x for x in needs(machines) if not between(x[1], x[2])]; assert not lost, ('not on the board', lost)
def named(machines, letters):
    by = {**{m['id']: m['name'] for m in machines}, **NAMES}; return 'all but ' + ', '.join(n for k, n in by.items() if k not in letters and k not in 'XBYE') if len(letters) > 8 else ', '.join(by[c] for c in letters)
