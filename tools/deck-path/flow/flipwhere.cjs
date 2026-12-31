// node flipwhere.cjs   for each way whose tug has no metres to change sides: where that is and how that part was found
const fs=require('fs'),src=fs.readFileSync(__dirname+'/cost.cjs','utf8').split('\n').slice(1,6).join('\n');
const run=new Function('require','__dirname','process',src.replace(/process\.argv\[2\]/g,"'new'").replace(/process\.argv\[3\]/g,"'once'").split('const isNew=')[0]+';return {jobs,W,plan,D};');
const {jobs,W,plan,D}=run(require,__dirname,process),{turningOf,swingM}=require(D+'way-tug.js');
module.exports={jobs,W,plan,D,turningOf,swingM};
const G=require(D+'geometry.js'),sum={};for(const[t,x0,name]of jobs){const x=x0.map(y=>({...y})),l=W.lineWay({plan,from:t.from,to:t.to,type:t.type,others:x,towed:[],isShut:()=>false,effort:{left:6e4}});if(!l.legs)continue;
for(const src of['raw','legs'])l[src].forEach((leg)=>{let last=null,m=0;for(let i=1;i<leg.length;i++){const d=G.gap(leg[i-1],leg[i]),k=turningOf(leg[i-1],leg[i])??0;if(Math.abs(k)<1/60){m+=d;continue;}if(last&&swingM(last.k,k)>m+.1){const a=[last.p.made??'circles',leg[i].made??'circles'].join('>');if(src==='legs'){(sum[a]??=[]).push(name);console.log(name,'k',(1/last.k).toFixed(0),(1/k).toFixed(0),'has',m.toFixed(1),'needs',swingM(last.k,k).toFixed(1),a,'step',d.toFixed(2),'at',leg[i].f,leg[i].r,'from start',G.gap(leg[i],t.from).toFixed(0),'to goal',G.gap(leg[i],t.to).toFixed(0),l.notes.isWhole?'WHOLE':'');}}last={k,p:leg[i]};m=0;}});}
console.log(Object.fromEntries(Object.entries(sum).map(([k,v])=>[k,[v.length,new Set(v).size]])));
