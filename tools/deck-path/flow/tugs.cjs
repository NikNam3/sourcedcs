// node tugs.cjs <plans…>   every tug, every quarter second, towing, driving or standing: over the deck's edge, in the island, on an elevator that is away; and whether it jumps from one place to another
const fs=require('fs'),CRC=__dirname+'/crc',D=CRC+'/src/flight/ship/deck/',G=require(D+'geometry.js'),plan=require(D+'plans/nimitz.js'),R=require('./road.cjs')(CRC),RIDE=80,rad=d=>d*Math.PI/180;
const m=s=>Math.floor(s/60)+':'+String(Math.floor(s%60)).padStart(2,'0'),all={};
for(const f of process.argv.slice(2)){const o=JSON.parse(fs.readFileSync(f)),jobs=[...o.tows,...o.failed,...o.moves.map(x=>({...x,isMove:true}))].sort((a,b)=>a.callS-b.callS),bad=new Map(),add=(k,t,s,x)=>{const key=k+' tug '+t,v=bad.get(key);if(v&&s-v.till<=1){v.till=s;v.most=Math.max(v.most,x);}else{if(v)bad.set(key+' @'+m(v.from),v);bad.set(key,{from:s,till:s,most:x});}};
for(let no=1;no<=6;no++){let was=null,wasIs='';for(let s=0;s<=o.endS;s+=.25){const t=jobs.filter(x=>x.tug===no&&x.callS<=s).at(-1);if(!t)continue;let p,is;
if(t.isMove){p=R.onRoad(t.road,s-t.callS);is=s<t.callS+t.longS?'drives':'stands';}else if(s<t.hookS-15){p=R.onRoad(t.road,s-t.callS);is='drives';}else if(t.goS===undefined||s<t.goS){p=R.tugOf({...t.from,type:t.type});is='at jet';}else{p=R.tugOf({...R.posAt(t.legs,Math.min(s,t.thereS)-t.goS),type:t.type});is=s<t.thereS?'tows':'stands';}
const a=rad(p.h??0),c=[[1.5,.9],[1.5,-.9],[-1.5,.9],[-1.5,-.9]].map(([x,y])=>({f:p.f+x*Math.cos(a)-y*Math.sin(a),r:p.r+x*Math.sin(a)+y*Math.cos(a)}));
const out=c.filter(q=>!G.isInside(plan.hull,q));if(out.length)add(is+' over the edge',no,s,Math.max(...out.map(q=>G.toEdge(plan.hull,q))));if(c.some(q=>G.isInside(plan.island,q)))add(is+' in the island',no,s,0);
for(const[l,rs]of Object.entries(o.rides))for(const x of rs)if(s>=x&&s<x+RIDE&&c.some(q=>G.isInside(plan.elevators[l].opening,q)))add(is+' on elevator '+l+' while away',no,s,0);
if(was){const d=Math.hypot(p.f-was.f,p.r-was.r);if(d>3)add(`jumps ${wasIs} > ${is}`,no,s,d);}was=p;wasIs=is;}}
for(const[k,v]of bad){const n=k.replace(/ tug .*/,'');(all[n]??=[]).push(`${f} ${k.match(/tug \d/)[0]} ${m(v.from)} ${(v.till-v.from+.25).toFixed(1)}s ${v.most.toFixed(1)}m`);}}
for(const[k,v]of Object.entries(all))console.log(k,v.length,'|',v.slice(0,5).join(' | '));console.log(process.argv.length-2,'plans looked at');
