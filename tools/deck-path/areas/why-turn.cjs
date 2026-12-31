// node why-turn.cjs <crc-sync that notes WHYS> <plan.json>   for each tow without a way: was a turning place tried on each line
const fs=require('fs'),[,,C,F]=process.argv,W=require(`${C}/src/flight/ship/deck/way.js`),plan=require(`${C}/src/flight/ship/deck/plans/nimitz.js`),{withTug}=require('./order.cjs')(C),WHO=require('./who.cjs')(C),o=JSON.parse(fs.readFileSync(F));
for(const t of o.tows){const jets=WHO(o,t);if(!jets)continue;const others=jets.filter(j=>j.id!==t.id);
globalThis.WHYS=[];globalThis.WL=[];const l=W.lineWay({plan,from:t.from,to:t.to,type:t.type,others,towed:[],isShut:withTug(plan,t.type,others,[t.from,t.to],()=>false),effort:{left:60000}});console.log(JSON.stringify({ok:!!l.legs,w:[...globalThis.WHYS],l:globalThis.WL?.[0],F,id:t.id,type:t.type}));}
