'use strict';
// A click on an aircraft on the status board offers what the Air Boss can tell it.
const PriflyPick = (root) => root.addEventListener('pointerdown', (e) => {
  const r = e.target.closest('[data-j]'), j = r && FLIGHTS.f.jets.find(x => x.id === +r.dataset.j), list = j ? TOWER.words(j) : []; if (!list.length) return;
  e.preventDefault(); Popup.show(r, { label: String(j.side), choices: list, pick: (w) => { TOWER.tell(j, w, Sim.here()); Sim.paint(); } });
});
