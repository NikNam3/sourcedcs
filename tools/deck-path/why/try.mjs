import * as E from './engine-test.mjs'; const i=+process.argv[2],t=()=>performance.now();let a=t();const ms=()=>{const b=Math.round(t()-a);a=t();return b+' ms';};
const sc=E.scene(i);console.log(i,sc.title,'jets',sc.jets.length,'waiting',E.queue(i).join(' '),'crew',sc.crew.length,sc.jets.filter(j=>j.isWaiting).map(j=>j.side+(j.isBelow?'v':'')).join(' '));ms();
const c=[];while(c.length<4){const x=E.call(i,c);if(!x)break;c.push(x);console.log(i,'call',JSON.stringify(x),ms());}
const s=c[0]?.side??E.queue(i)[0];const p=E.places(i,s);console.log(i,'places',s,p.seen.length,JSON.stringify(p.seen.reduce((o,x)=>(o[x.why]=(o[x.why]??0)+1,o),{})),JSON.stringify(p.to),p.metres,ms());
if(p.to){const w=E.way(i,s,p.to);console.log(i,'way curves',w.tried,w.isCurve,'cells',w.cells.length/3,'m',w.metres,w.sec,'stops',w.stops,'searched',!!w.searched,ms());}
const m=E.team(i,s);console.log(i,'team',m.type,m.tugs.map(x=>`${x.id} ${x.fits} drive ${x.sec} ready ${x.ready} ${x.list?.map(l=>l.post+' '+l.id+' '+l.sec).join(',')}`).join(' | '),ms());
const b=m.tugs[0],crew={tug:b.id,people:['director','bar','chocks'].map(q=>b.list.find(l=>l.post===q).id)};for(const id of [crew.tug,...crew.people]){const w=E.walk(i,s,id,crew);console.log(i,'walk',id,'cells',w.cells.length/2,'m',w.metres,'straight',w.straight,'sec',w.sec,'waits',w.waits,ms());}
for(const q of E.queue(i).slice(0,9))console.log(i,'can',JSON.stringify(E.can(i,q)),ms());
