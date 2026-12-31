// node bench.cjs <workers> <old> <new> <variants: A=1,B=2;A=3 or -> <plan …>   hard.cjs for every plan and variant, side by side at low priority; the answers as JSON lines
const { spawn } = require('child_process'), os = require('os'), [, , N, A, B, V, ...plans] = process.argv; os.setPriority(0, os.constants.priority.PRIORITY_LOW);
const jobs = (V === '-' ? [''] : V.split(';')).flatMap(v => plans.map(plan => ({ v, plan }))), s = performance.now(); let on = 0, at = 0;
const next = () => { while (on < Number(N) && at < jobs.length) { const j = jobs[at++], env = { ...process.env, ...Object.fromEntries(j.v.split(',').filter(Boolean).map(x => x.split('='))) }; on += 1; let out = ''; const c = spawn(process.execPath, ['hard.cjs', `${__dirname}/${A}`, `${__dirname}/${B}`, j.plan], { cwd: __dirname, env }); const t = setTimeout(() => c.kill(), 100000);
  c.stdout.on('data', d => { out += d; }); c.stderr.on('data', d => { out += d; }); c.on('close', (code) => { clearTimeout(t); on -= 1; console.log(JSON.stringify({ v: j.v, plan: j.plan, code, out })); next(); }); }
  if (!on && at === jobs.length) console.error(`${jobs.length} runs in ${((performance.now() - s) / 1000).toFixed(1)} s on ${N} workers`); };
next();
