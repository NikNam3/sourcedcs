'use strict';
// The Air Officer Indicator Station: the type of the next aircraft to land is lit once the arresting gear and the lens are set for it, so it stays dark while a jet is in the landing area.
const PriflyNext = (() => {
  const $ = (id) => document.getElementById(id), s = Sim.s, F = FLIGHTS, f = F.f, TYPES = ['F14', 'FA18', 'E2', 'C2', 'S3']; let html = '';
  /** Way still to go; an emergency goes first. */
  const togo = (j) => j.emerg ? -1 : j.state === 'PATTERN' ? j.path.length - j.leg - j.part / 100 : j.state === 'APPROACH' ? 20 + j.r : 60;
  const next = () => f.jets.filter(j => ['PATTERN', 'APPROACH', 'BOLTER'].includes(j.state)).sort((a, b) => togo(a) - togo(b))[0];
  function draw(c) {
    const set = c.phase === 'RECOVER' && !f.jets.some(j => j.state === 'ABOARD' && s.now - j.trapped < F.CLEAR), type = set ? next()?.type : null;
    const h = '<i title="Arresting gear and lens are set for this type">NEXT AIRCRAFT</i>' + TYPES.map(t => `<span class="${t === type ? 'on' : ''}">${t}</span>`).join('');
    if (h !== html) $('pnext').innerHTML = html = h;
  }
  return { draw };
})();
