"""The deck board: the only thing the machines know of each other. (id, part, what stands there, who writes it, who reads it), machines by their letter, B D Y E the carrier's own, X a person at a panel.
check() fails when a row of one machine needs another and no entry carries it, or when a status has two writers."""
import re
KINDS = 'TULGSR'
PARTS = [('order', 'Orders', 'from the panels'), ('task', 'Tasks', 'what somebody is to do'), ('status', 'Status', 'each about itself'), ('claim', 'Claims', 'who has what')]
BOARD = [
 ('orders', 'order', 'tow, taxi, raise, launch, recover', 'X', 'QJDYBEF'),
 ('crewTask', 'task', 'Crewman: post, thing to pick up, put on or take off, sign to show', 'Q' + KINDS, 'P'),
 ('vehicleTask', 'task', 'Vehicle: go there, pull, go home', 'TL', 'K'),
 ('goal', 'task', 'Place to be, or what to stay beside', 'PK', 'M'),
 ('job', 'status', 'Job: kind, state, step', 'Q' + KINDS, 'PKHJQDF' + KINDS),
 ('crewman', 'status', 'Crewman: state, post, what he carries', 'P', 'QKHM' + KINDS),
 ('vehicle', 'status', 'Vehicle: state', 'K', 'PHJM' + KINDS),
 ('equipment', 'status', 'Equipment: state, who has it', 'H', 'PKJMTUL'),
 ('coldJet', 'status', 'Cold jet: state, what it needs', 'J', 'QKHMBE' + KINDS),
 ('playerJet', 'status', 'Player\u2019s jet: where it is, engines', 'A', 'QPHMDF' + KINDS),
 ('movement', 'status', 'Movement: where he is, there, no way', 'M', 'PKQ'),
 ('landingArea', 'status', 'Landing area', 'D', 'QRM'),
 ('catapult', 'status', 'Catapult', 'Y', 'QPSG'),
 ('deflector', 'status', 'Deflector', 'F', 'QPMGS'),
 ('elevator', 'status', 'Elevator', 'E', 'JM'),
 ('respot', 'status', 'Respot: where each jet belongs', 'B', 'QJT'),
 ('taken', 'claim', 'Who works for which job', 'Q', 'PKHJQ'),
 ('room', 'claim', 'Deck that is in use: ways and places', 'M', 'MTGQEF'),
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
                    if n in known and n[0] != m['id']: yield (r[0], m['id'], n[0]) if isAfter else (r[0], n[0], m['id'])
def check(machines):
    for e in BOARD: assert e[1] != 'status' or e[0] == 'job' or len(e[3]) == 1, ('two write one status', e)
    from machines import STEPS # each step: known states, tasks and waits that the board carries, and none forgotten
    states = {m['id']: m['states'] for m in machines}
    for k, steps in STEPS.items():
        assert list(steps) == states[k], ('steps', k)
        for step, (tasks, waits) in steps.items():
            assert tasks and waits, ('nothing to do or to wait for', k, step)
            assert all(between(k, who) for who, _ in tasks), (k, step); assert all(w == 'claim' and 'room' in between('M', k) or st in states[w] and between(w, k) for w, st, _ in waits), (k, step)
    lost = [x for x in needs(machines) if not between(x[1], x[2])]; assert not lost, ('not on the board', lost)
def named(machines, letters):
    by = {**{m['id']: m['name'] for m in machines}, **NAMES}; out = []
    if set(KINDS) <= set(letters): letters = [c for c in letters if c not in KINDS]; out = ['every kind of job']
    return ', '.join([by[c] for c in letters] + out)
