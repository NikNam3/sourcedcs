// node run.cjs <version,version> [threads]   every way with each version, summed; low priority
const fs=require('fs'),os=require('os'),{spawn}=require('child_process');process.chdir(__dirname);const V=process.argv[2].split(','),N=+(process.argv[3]??14);
const plans=[...fs.readdirSync('t8').map(f=>'t8/'+f),'t7/m-4-40.json','r7/R-4.json',...fs.readdirSync('../deck-plan/s14').map(f=>'../deck-plan/s14/'+f)].filter(f=>f.endsWith('.json'));const jobs=V.flatMap(v=>plans.map(p=>[v,p])),R=[];const t0=Date.now();let run=0;
const next=()=>{const j=jobs.shift();if(!j){if(!run)end();return;}run++;const c=spawn(process.execPath,['direct.cjs',j[1]]);try{os.setPriority(c.pid,19);}catch{}let o='',e='';c.stdout.on('data',d=>o+=d);c.stderr.on('data',d=>e+=d);c.on('close',k=>{if(k){console.log('FAILED',...j,e.slice(0,300));process.exit(1);}R.push(...o.trim().split('\n').filter(Boolean).map(x=>JSON.parse(x)));run--;next();});};
function end(){fs.writeFileSync('direct.out',R.map(r=>JSON.stringify(r)).join('\n'));console.log(R.length,'took',((Date.now()-t0)/1000).toFixed(0));}
for(let i=0;i<N;i++)next();
