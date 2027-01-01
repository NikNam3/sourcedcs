// node rebox.mjs: each of the four boxes onto its man, found by name (the list of walkers changes its order).
import { connect } from './dcs.mjs';
import { openStage } from './stage.mjs';
const s = await openStage(connect(), { at: [0, -2] });
const men = await s.men();
for (const [i, name] of ['yellow-06', 'brown-7', 'director', 'yellow-11'].entries()) {
  const at = [[-110, -30], [-112, -30], [-70, -3], [-70, 3]][i];
  const m = men.filter(x => x.name === name).sort((a, b) => Math.hypot(a.f - at[0], a.r - at[1]) - Math.hypot(b.f - at[0], b.r - at[1]))[0];
  console.log(await s.hook(`S.movers.over${i}.man=${m.k} return "over${i} -> ${name} at ${m.f} ${m.r}"`));
}
process.exit(0);
