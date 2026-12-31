const fs=require('fs'),D='DEV/sourcedcs-crew/crc-sync/src/flight/ship/deck/',P=require(D+'plans/index.js').NIMITZ,K=require(D+'keep-clear.js'),O=require(D+'outline.js');
const set=process.argv[3]??'LAUNCH',l=JSON.parse(fs.readFileSync(process.argv[2])).layouts[set],q={plan:P,setFor:set,landers:0,lifts:[],hasTeams:true},may=K.roomToPark(q,K.clearOf(q));
const move={'721':{f:-64,r:-5.5,h:270}},on=[],out=[],no=[];const M=Number(process.argv[4]??9);
const js=l.jets.map(j=>({...j,...move[j.side]}));js.sort((a,b)=>may(b,b.type)-may(a,a.type));
for(const j of js){let best=null;for(let df=-M;df<=M;df+=0.5)for(let dr=-M;dr<=M;dr+=0.5)for(const dh of [0,-5,5,-10,10,-20,20]){const c=Math.hypot(df,dr)+Math.abs(dh)*0.1;if(best&&c>=best.c)continue;const p={f:Math.round((j.f+df)*2)/2,r:Math.round((j.r+dr)*2)/2,h:Math.round(((j.h+dh+540)%360)-180),type:j.type,side:j.side};if(!may(p,j.type))continue;if(on.some(o=>Math.hypot(o.f-p.f,o.r-p.r)<30&&O.gapOf(o,p)<1.25))continue;best={c,p};}
 if(best){on.push(best.p);out.push(best);}else no.push(j.side);}
console.log(out.map(x=>`${x.p.side} ${x.p.type} [${x.p.f}, ${x.p.r}, ${x.p.h}] moved ${x.c.toFixed(1)}`).join('\n'));console.log('no place',no.join());
fs.writeFileSync(__dirname+'/yours/fitted.json',JSON.stringify(on));
