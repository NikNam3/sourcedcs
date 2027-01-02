"""The deck board: the only thing the machines know of each other. (id, part, what stands there, who writes it, who reads it), machines by their letter, D Y E the carrier's own, @ a person at a panel.
check() fails when a row of one machine needs another and no entry carries it, when a status has two writers; flows.py checks the jobs' flows."""
import re
PARTS = [('order', 'Orders', 'from the panels'), ('task', 'Tasks', 'what somebody is to do'), ('status', 'Status', 'each about itself'), ('claim', 'Claims', 'who has what')]
BOARD = [
 ('orders', 'order', 'tow, taxi, raise, launch, recover', '@', 'QJDYBEFZX'),
 ('goTo', 'task', 'Go to: who, where, also aside and home', 'Q', 'M'),
 ('workOn', 'task', 'Work on: who, thing, new state', 'Q', 'P'),
 ('handOver', 'task', 'Hand over: who, to DCS or back', 'Q', 'P'),
 ('assign', 'task', 'Assign: catapult crew, jet or none', 'Q', 'Y'),
 ('signal', 'task', 'Signal: who, pilot, what', 'Q', 'I'),
 ('tugJobs', 'task', 'Tug jobs: for each tractor the one it does and the next, who is first at a crossing', 'B', 'QXK'),
 ('clear', 'task', 'Clear this spot: who, to where', 'X', 'QP'),
 ('job', 'status', 'Job: kind and its priority, state, step of its flows', 'Q', 'PKHCOWJADFMZBX'),
 ('crewman', 'status', 'Crewman: state, post, what he carries', 'P', 'QKHCOWMIA'),
 ('vehicle', 'status', 'Vehicle: state, who is with it', 'K', 'QPHWM'),
 ('towBar', 'status', 'Tow bar: on which jet, by hand, in which rack, tractor connected', 'H', 'QPKCMJAI'),
 ('chocks', 'status', 'Jet: its chocks, on or off', 'C', 'QPKHOWJMIA'),
 ('hose', 'status', 'Fuel hose: who has it, connected', 'O', 'QPWM'),
 ('weapons', 'status', 'Weapon pallet: at the farm, on which forklift, at which jet, loaded', 'W', 'QPO'),
 ('sign', 'status', 'Sign', 'I', 'QPA'),
 ('coldJet', 'status', 'Cold jet: state, place, what it needs', 'J', 'QKHCOWMBEX'),
 ('ownPower', 'status', 'Jet under its own power: where it is, engines, speed', 'A', 'QPIWMDFYCOZHBX'),
 ('clearance', 'status', 'Clearance: thumbs up, sent where, still coming', 'Z', 'QPIMFYCAOX'),
 ('movement', 'status', 'Movement: where he is, stopped and why, there, no route', 'M', 'QPKHCOWJBXI'),
 ('landingArea', 'status', 'Landing area', 'D', 'QMX'),
 ('catapult', 'status', 'Catapult, and which jet its crew has', 'Y', 'QPIAZ'),
 ('deflector', 'status', 'Deflector', 'F', 'QPMI'),
 ('elevator', 'status', 'Elevator', 'E', 'JMQBX'),
 ('respot', 'status', 'Respot: where each jet belongs, the whole tow order', 'B', 'QJX'),
 ('taken', 'claim', 'Who works for which job', 'Q', 'PKHCOWJ'),
 ('wanted', 'claim', 'Ground wanted: who, his whole route', 'M', 'X'),
 ('given', 'claim', 'Ground given: to which metre, then wait for whom', 'X', 'MQBCIEFPA'),
]
NAMES = {'@': 'HANDLER, PRIFLY', 'D': 'Landing area', 'Y': 'Catapult', 'E': 'Elevator'}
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
    by = {**{m['id']: m['name'] for m in machines}, **NAMES}; return 'all but ' + ', '.join(n for k, n in by.items() if k not in letters and k not in '@YE') if len(letters) > 8 else ', '.join(by[c] for c in letters)
