// counts for one way: what is tried in each round
const fs=require('fs'),path=require('path'),Module=require('module');const C=process.argv[2],NO=+process.argv[4];
const N=globalThis.N={};const orig=Module.prototype._compile;
Module.prototype._compile=function(src,f){if(f.endsWith('way-split.js')){const r=(a,b)=>{if(src.split(a).length!==2)throw Error('anchor '+a);src=src.replace(a,b)};
r("    if (t.is !== undefined) return t.is;","    if (t.is !== undefined) return t.is; N.walked=(N.walked??0)+1; const T0=performance.now(); try {");
r("    return t.is;\n  }","    N[t.is?'fits':stuck?'stuckRough':'stuckExact']=(N[t.is?'fits':stuck?'stuckRough':'stuckExact']??0)+1; return t.is; } finally { N.walkMs=(N.walkMs??0)+performance.now()-T0; }\n  }");
r("    mine.set(y, all); return all;","    N.pairs=(N.pairs??0)+1; N.curves=(N.curves??0)+all.length; mine.set(y, all); return all;");
r("    const row = rowThrough(layers);","    const w0=N.walked??0,p0=N.pairs??0,c0=N.curves??0,t0=performance.now(); const row = rowThrough(layers); console.log('round',n+1,'layers',layers.map(l=>Math.round(l.m)+'m:'+l.places.length).join(' '),'| pairs',(N.pairs??0)-p0,'curves',(N.curves??0)-c0,'walked',(N.walked??0)-w0,row?'THROUGH':'none',(performance.now()-t0).toFixed(1)+' ms');");
}return orig.call(this,src,f)};
const W=require(`${C}/src/flight/ship/deck/way.js`),plan=require(`${C}/src/flight/ship/deck/plans/nimitz.js`),{withTug}=require('./order.cjs')(C);
const o=JSON.parse(fs.readFileSync(process.argv[3]));o.tows.sort((a,b)=>a.goS-b.goS);const t=o.tows[NO-1];
const others=o.start.filter(j=>j.id!==t.id&&!o.below.some(b=>b.id===j.id&&b.belowS<=t.goS)).map(j=>{let p=j;for(const x of o.tows)if(x.id===j.id&&x.goS<=t.goS)p=x.to;return{type:j.type,f:p.f,r:p.r,h:p.h}});
const log=console.log;for(let n=0;n<12;n++){for(const k in N)delete N[k];console.log=n===11?log:()=>{};const s=performance.now();W.findWay({plan,from:t.from,to:t.to,type:t.type,others,towed:[],isShut:withTug(plan,t.type,others,[t.from,t.to],()=>false),effort:{left:60000}});if(n===11)log(t.type,t.id,(performance.now()-s).toFixed(0)+' ms',N)}
