const {monitorCategories,spec,targets}=require('./categories.cjs')
const {latest,next}=require('./calendar.cjs')
const {counts,rates}=require('./direction.cjs')
const fs=require('node:fs'),assert=require('node:assert/strict')
const {bars,score}=require('./scan.cjs'),{research}=require('./research.cjs')
const isolated=process.argv.includes('--fifteen-only')
const categories=isolated?['C15','D']:monitorCategories
const {day,requested,priceScreen,scanned,excluded,summary,alerts,watch,snapshot,researchOnly}=JSON.parse(fs.readFileSync(isolated?'supervisor/private/fifteen/latest.json':'latest.json'))
assert.equal(!!researchOnly,isolated)
assert.equal(day,latest())
const {universe,eligible,minimum}=require('./universe.cjs')
const {all,symbols,below,missing,closes}=universe(day)
assert.deepEqual(priceScreen,{minimum,total:all.length,above:symbols.length,atOrBelow:below.length,missing:missing.length})
const names=new Set([...symbols,...missing])
assert.equal(names.size,requested)
assert.equal(scanned+excluded.length,requested)
assert.deepEqual(summary.map(s=>s.category),categories)
assert.equal(snapshot.length,scanned*categories.length)
for(const r of excluded)assert(names.delete(r.symbol))
for(const r of [...snapshot,...watch]){
 assert(names.has(r.symbol)&&eligible(r.close))
 assert.equal(r.close,closes.get(r.symbol))
 assert(categories.includes(r.category))
 assert.equal(r.through,next(day,spec(r.category).h))
}
for(const s of summary){
 const a=snapshot.filter(r=>r.category===s.category)
 assert.equal(new Set(a.map(x=>x.symbol)).size,scanned)
 assert.equal(a.reduce((sum,r)=>sum+r.n,0),s.n)
 assert.equal(a.reduce((sum,r)=>sum+r.wins,0),s.hits)
 for(const r of a){assert(names.has(r.symbol));assert.equal(r.day,day)}
}
assert.deepEqual(alerts,watch.filter(r=>r.active))

// Recount the new 15-session studies directly from OHLC data, including
// historical methods that are inactive today. Never infer a first side when
// both barriers were touched on the same daily bar.
function replay15(rows,signals,d,either){
 let n=0,wins=0,free=0
 const sides=counts()
 for(let i=0;i<rows.length-1;i++){
  if(rows[i].date<'2026'||i<free||signals[i]!==d)continue
  free=i+15
  if(free>=rows.length)break
  n++
  const price=rows[i].close
  let up=Infinity,down=Infinity
  for(let j=i+1;j<=free;j++){
   if(rows[j].high/price>=1.5-Number.EPSILON)up=Math.min(j,up)
   if(rows[j].low/price<=.5+Number.EPSILON)down=Math.min(j,down)
  }
  const first=Math.min(up,down)
  if(Number.isFinite(either?first:d===1?up:down))wins++
  sides[!Number.isFinite(first)?'neither':up===down?'both':up<down?'up':'down']++
 }
 return {n,wins,active:signals.at(-1)===d&&rows.length-1>=free,...rates(either?sides:null)}
}
for(const r of watch){
 const {h,t,either}=spec(r.category),d=r.direction==='bull'?1:-1
 if(!r.active&&h!==15)continue
 const rows=bars(r.symbol),signals=research(rows,h,t,'2026',.04,.25,null,r.category).find(m=>m.name===r.method).signals
 if(r.active)assert.equal(signals.at(-1),d)
 assert.deepEqual({bullAbove:r.bullAbove,bearBelow:r.bearBelow},targets(r.close,r.category))
 if(h===15){
  for(const [field,value] of Object.entries(replay15(rows,signals,d,either)))assert.equal(r[field],value,r.symbol+' '+r.category+' '+field)
 }
 const {w,n}=score(rows,signals,h,t,d,'2026','9999',undefined,r.category)
 assert(w*10>n*9&&w===r.wins&&n===r.n)
 assert(Math.abs(rows.at(-1).close*(1+d*t)-r.threshold)<.000001)
}
console.log('Verified universe, all categories, totals, and active signals',requested,scanned,alerts.length)
