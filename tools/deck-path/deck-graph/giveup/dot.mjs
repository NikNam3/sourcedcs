import { createRequire } from 'node:module';const H=process.env.HOME+'/dev/personal/carrier-mission/deck-graph/',L=createRequire(import.meta.url)('./way-line-dot.js');const fs=(await import('node:fs')).default,{roads,gap}=await import(H+'route.mjs');const no=process.argv[2],S=JSON.parse(fs.readFileSync(H+(no?`decks/${no}/`:'')+'standby.json')),B=JSON.parse(fs.readFileSync(H+(no?`decks/${no}/`:'')+'plan-full.json')),R=roads(process.env.HOME+'/dev/personal/sourcedcs-crew',S.lifts);
const ask=(j,to,others)=>{const q={plan:R.plan,from:j,to,type:j.type,others,towed:[],isShut:()=>false,isWide:true},l=L.linesOf(q).next().value;return {ok:Boolean(l&&!l.isTight),dot:q.dot}};
const min=(sets)=>{const u=[...new Map(sets.map(a=>[[...new Set(a)].sort().join('+'),[...new Set(a)]])).values()].filter(a=>a.length);return u.filter(a=>!u.some(b=>b!==a&&b.length<a.length&&b.every(x=>a.includes(x))))};

let lines=0;const draw=(j,to,o)=>{lines++;return ask(j,to,o)};
const goalsOf=(j)=>[...S.ends.map((e,i)=>({...e,key:`P${i+1}`})).filter(e=>!e.over&&e.type===j.type&&!S.starts.some(k=>k.type===e.type&&gap(k,e)<1.5)),...(j.type===B.down&&!j.over?B.nos.flatMap(x=>R.seats(x,j.type).map((q,i)=>({...q,key:`E${x}${i?'r':'l'}`}))):[])];
const ways=S.starts.flatMap(j=>goalsOf(j).map(to=>{const rest=S.starts.filter(k=>k!==j),here=to.key[0]==='E'?rest.filter(k=>gap(k,to)<24&&R.gapOf(k,to)<.5):[];return{j,to,others:rest.filter(k=>!here.includes(k))}}));
// old
R.count.lines=0;let t=performance.now();for(const w of ways)R.inWay(w.j.type,w.j,w.to,w.others);const oldMs=performance.now()-t,oldL=R.count.lines;

lines=0;t=performance.now();let free=0;const un={},deep={},got=[];
for(const w of ways){let o=w.others,a=draw(w.j,w.to,o);if(a.ok){free++;continue}const necks=[];let bad=null;while(!a.ok){const sets=(a.dot?.who??[]).map(x=>[x]);if(!sets.length){bad=a.dot?.kind??'LATER';break}necks.push(sets);const gone=new Set(sets.flat());o=o.filter(x=>!gone.has(x.id));a=draw(w.j,w.to,o)}if(bad){const k=`${bad} at ${necks.length+1}`;un[k]=(un[k]??0)+1;}else{deep[necks.length]=(deep[necks.length]??0)+1;got.push({w,necks})}}
const ms=performance.now()-t,l1=lines;
// is it right? one of each bottleneck leaves: is there a line then
let all=0,some=0,none=0;const show=[];for(const {w,necks} of got){const combos=necks.reduce((c,n)=>c.flatMap(x=>n.map(y=>[...x,...y])),[[]]),its=combos.slice(0,40),ok=its.filter(c=>ask(w.j,w.to,w.others.filter(o=>!c.includes(o.id))).ok).length;if(ok===its.length)all++;else if(ok)some++;else none++;if(!show.some(s=>s.startsWith(w.j.id)))show.push(`${w.j.id} -> ${w.to.key}: ${necks.map(n=>n.map(x=>x.join('+')).join(' or ')).join('  AND  ')} (${ok} of ${its.length} open it)`)}
console.log(no??'1','ways',ways.length,'free',free,'| OLD',oldL,'lines',oldMs.toFixed(0),'ms | NEW',l1,'lines',ms.toFixed(0),'ms | bottlenecks',JSON.stringify(deep),'| unresolved',JSON.stringify(un),'| every choice opens it',all,'some do',some,'none does',none,'\n  '+show.join('\n  '));
