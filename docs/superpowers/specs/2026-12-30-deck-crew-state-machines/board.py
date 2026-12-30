"""The deck board: the only thing the machines know of each other. (id, part, what stands there, who writes it, who reads it), machines by their letter, B D Y E the carrier's own, X a person at a panel.
check() fails when a row of one machine needs another and no entry carries it, when a status has two writers, or when a line of a to-do list asks nobody or waits for nothing that exists."""
import re
PARTS = [('order', 'Orders', 'from the panels'), ('task', 'Tasks', 'what somebody is to do'), ('status', 'Status', 'each about itself'), ('claim', 'Claims', 'who has what')]
BOARD = [
 ('orders', 'order', 'tow, taxi, raise, launch, recover', 'X', 'QJDYBEF'),
 ('crewTask', 'task', 'Crewman: post, thing to work on, pilot to guide', 'Q', 'PI'),
 ('vehicleTask', 'task', 'Vehicle: go there, pull', 'Q', 'K'),
 ('goal', 'task', 'Place to be, or what to stay beside', 'PK', 'M'),
 ('job', 'status', 'Job: kind, state, line of its list', 'Q', 'PKHCOWJADF'),
 ('crewman', 'status', 'Crewman: state, post, what he carries', 'P', 'QKHCOWMI'),
 ('vehicle', 'status', 'Vehicle: state, place', 'K', 'QPHWJM'),
 ('towBar', 'status', 'Tow bar: which ends are connected', 'H', 'QPKCM'),
 ('chocks', 'status', 'Chocks: on or off', 'C', 'QPKHOWJM'),
 ('hose', 'status', 'Fuel hose: who has it, connected', 'O', 'QPWM'),
 ('weapons', 'status', 'Weapons: on the cart, on the jet', 'W', 'QPO'),
 ('sign', 'status', 'Director\u2019s sign', 'I', 'QPA'),
 ('coldJet', 'status', 'Cold jet: state, place, what it needs', 'J', 'QKHCOWMBE'),
 ('playerJet', 'status', 'Player\u2019s jet: where it is, engines', 'A', 'QPIWMDF'),
 ('movement', 'status', 'Movement: where he is, there, no way', 'M', 'QPK'),
 ('landingArea', 'status', 'Landing area', 'D', 'QM'),
 ('catapult', 'status', 'Catapult', 'Y', 'QPI'),
 ('deflector', 'status', 'Deflector', 'F', 'QPMI'),
 ('elevator', 'status', 'Elevator', 'E', 'JM'),
 ('respot', 'status', 'Respot: where each jet belongs', 'B', 'QJ'),
 ('taken', 'claim', 'Who works for which job', 'Q', 'PKHCOWJ'),
 ('room', 'claim', 'Deck that is in use: ways and places', 'M', 'QCIEF'),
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
def check(machines, lists):
    for e in BOARD: assert e[1] != 'status' or len(e[3]) == 1, ('two write one status', e)
    states = {m['id']: m['states'] for m in machines}
    for l in lists:
        for tasks, waits in l['lines']:
            assert tasks and waits and all(who in 'PK' and between('Q', who) for who, _ in tasks), (l['id'], tasks)
            assert all('room' in between('M', 'Q') if w == 'claim' else st in states[w] and between(w, 'Q') for w, st, _ in waits), (l['id'], waits)
    lost = [x for x in needs(machines) if not between(x[1], x[2])]; assert not lost, ('not on the board', lost)
def named(machines, letters):
    by = {**{m['id']: m['name'] for m in machines}, **NAMES}; return 'all but ' + ', '.join(n for k, n in by.items() if k not in letters and k not in 'XBYE') if len(letters) > 9 else ', '.join(by[c] for c in letters)
