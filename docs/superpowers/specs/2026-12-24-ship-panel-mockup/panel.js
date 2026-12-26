'use strict';
// The simulation: its clock, its wind and the page's theme. Nothing here is part of a panel.
(() => {
  const $ = (id) => document.getElementById(id), s = Sim.s;
  let rate = ['#HELM', '#AIRPLAN', '#FORMATION', '#RADAR'].includes(location.hash) ? 5 : 60, playing = true, last = 0;
  const RATES = [['PAUSE', 0], ['1x', 1], ['5x', 5], ['60x', 60], ['300x', 300]];
  $('rates').innerHTML = RATES.map(([n, r]) => `<button data-r="${r}">${n}</button>`).join('');
  const showRate = () => [...$('rates').children].forEach(b => b.classList.toggle('on', +b.dataset.r === (playing ? rate : 0)));
  $('rates').onclick = (e) => { const r = e.target.dataset.r; if (r === undefined) return; playing = +r > 0; if (playing) rate = +r; showRate(); };

  function paint() { const c = Sim.current(); $('clock').textContent = hhmm(Math.floor(s.now)) + 'Z'; if (!location.hash || !$('test').hidden) MapView.draw(); Seats.draw(c); }

  Sim.paint = paint; Sim.rate = () => rate; Sim.setRate = (r) => { rate = r; showRate(); };
  // CRC's themes (settings.js THEMES): classes on the body, nothing else
  const THEMES = { GREY: [], BLACK: ['black-white'], LIGHT: ['light'], WHITE: ['black-white', 'light'] };
  const theme = (name) => { for (const c of ['black-white', 'light']) document.body.classList.toggle(c, THEMES[name].includes(c)); $('themes').innerHTML = Object.keys(THEMES).map(n => `<button data-theme="${n}" class="${n === name ? 'on' : ''}">${n}</button>`).join(''); };
  theme('GREY'); $('themes').onclick = (e) => { if (e.target.dataset.theme) theme(e.target.dataset.theme); };
  $('reset').onclick = () => { Winding.again(); paint(); }; $('zs').onclick = () => { MapView.near(); paint(); }; $('za').onclick = () => { MapView.all(); paint(); };
  const wind = () => { const w = { from: +$('wd').value, kt: +$('ws').value, gust: +$('wx').value }; $('od').textContent = n3(w.from); $('os').textContent = w.kt + ' kt'; $('og').textContent = w.gust + ' kt'; Sim.setWind(w); paint(); };
  for (const i of ['wd', 'ws', 'wx']) $(i).oninput = wind;
  const south = () => { const m = +$('sl').value; $('ol').textContent = `${Math.floor(m / 60)}\u00b0${String(m % 60).padStart(2, '0')}'N`; Sim.setSouth(m / 60); paint(); };
  $('sl').oninput = south; wind(); south(); showRate();
  requestAnimationFrame(function loop(n) { if (playing) { Sim.tick(Math.min(200, n - last) / 60000 * rate); paint(); } last = n; requestAnimationFrame(loop); });
})();
