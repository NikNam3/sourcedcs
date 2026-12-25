'use strict';
// Around the plot, as on the SPN-46 console: the needles in their box, what the controller says as a number, and the lamps for the deck.
const FinalSide = (() => {
  const T = FinalScope.text, X = 755, Y = 444, W = 78, H = 74, FULL = { el: 1.5, az: 2 }, clip = (v, n) => Math.max(-1, Math.min(1, v)) * (n - 3), f = (v) => v.toFixed(1);
  /** The marker in the middle is the jet, the lines are the glidepath and the final bearing: `el` degrees high, `az` degrees right. */
  function needles(m) {
    const o = `<path class="ln" d="M${X - W} ${Y - H}h${2 * W}v${2 * H}h${-2 * W}Z"/><path class="fpm" d="M${X - 15} ${Y}h9M${X + 6} ${Y}h9M${X} ${Y - 6}v-6"/><circle class="fpm" cx="${X}" cy="${Y}" r="6"/>`;
    return m ? `${o}<path class="nd ${m.bad.el ? 'rd' : ''}" d="M${X - W} ${f(Y + clip(m.el / FULL.el, H))}h${2 * W}"/><path class="nd ${m.bad.az ? 'rd' : ''}" d="M${f(X - clip(m.az / FULL.az, W))} ${Y - H}v${2 * H}"/>` : o;
  }
  /** `lit` is the one lamp that is on. */
  const lamps = (lit) => [['READY', 'g'], ['FOUL', 'r'], ['LAUNCH', ''], ['CLOSED', ''], ['TURN', '']].map(([t, c], i) => `<g class="lamp ${t === lit ? `on ${c}` : ''}"><rect x="${44 + i * 82}" y="594" width="74" height="26"/>${T(81 + i * 82, 611, t, '', 'middle')}</g>`).join('');
  const value = (y, k, v) => T(X - W, y, k, 'sc') + T(X + W, y, v, 'vl', 'end');
  const draw = (j, m, hd, lit) => (j ? T(44, 22, j.side, 'vl') + T(92, 22, j.type === 'F14' ? 'F-14' : 'F/A-18', 'sc') : '') + value(290, 'HDG', j ? n3(hd.now) : '\u2013') + value(322, 'HOLD', j ? n3(hd.need) : '\u2013') + needles(m) + lamps(lit);
  return { draw };
})();
