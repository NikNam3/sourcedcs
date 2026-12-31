// node pick.cjs   the two best Launch decks with 26 jets and the best with 22 out of try/ into out/
const fs = require('fs'), best = (re, n) => fs.readdirSync('try').filter(f => re.test(f)).map(f => [f, JSON.parse(fs.readFileSync(`try/${f}`))]).sort((a, b) => a[1].cost - b[1].cost).slice(0, n);
[...best(/^LAUNCH-26-/, 2), ...best(/^L22-/, 1)].forEach(([f, d], i) => { fs.writeFileSync(`out/LAUNCH-${i + 1}.json`, JSON.stringify({ ...d, cost: i })); console.log('ABC'[i], f, d.places.length, d.cost); });
