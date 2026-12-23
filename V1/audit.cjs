const {categories,spec,targets}=require('./categories.cjs')
const fs=require('node:fs'),assert=require('node:assert/strict')
const {bars,score}=require('./scan.cjs'),{research}=require('./research.cjs')
const {day,requested,priceScreen,scanned,excluded,summary,alerts,watch,snapshot}=JSON.parse(fs.readFileSync('latest.json'))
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
}
for(const s of summary){
 const a=snapshot.filter(r=>r.category===s.category)
 assert.equal(new Set(a.map(x=>x.symbol)).size,scanned)
 assert.equal(a.reduce((sum,r)=>sum+r.n,0),s.n)
 assert.equal(a.reduce((sum,r)=>sum+r.wins,0),s.hits)
 for(const r of a){assert(names.has(r.symbol));assert.equal(r.day,day)}
}
assert.deepEqual(alerts,watch.filter(r=>r.active))
for(const r of alerts){
 const {h,t}=spec(r.category),d=r.direction==='bull'?1:-1
 const rows=bars(r.symbol),signals=research(rows,h,t).find(m=>m.name===r.method).signals
 assert.equal(signals.at(-1),d)
 assert.deepEqual({bullAbove:r.bullAbove,bearBelow:r.bearBelow},targets(r.close,r.category))
 const {w,n}=score(rows,signals,h,t,d,'2026','9999')
 assert(w*10>n*9&&w===r.wins&&n===r.n)
 assert(Math.abs(rows.at(-1).close*(1+d*t)-r.threshold)<.000001)
}
console.log('Verified universe, all categories, totals, and active signals',requested,scanned,alerts.length)
