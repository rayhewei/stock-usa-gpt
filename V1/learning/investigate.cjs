'use strict'
// Owner workpapers. These checks ask what each method would have done on
// an already identified miss. They cannot contribute a single forward hit.
const {spec}=require('../categories.cjs')
const {eligible,passesScreen,universe}=require('../universe.cjs')
const {measure}=require('./cases.cjs')
const {prices}=require('./scanner.cjs')
const {magnitude}=require('../gpu-research/magnitude.cjs')
const {exhaustion,levels}=require('../candles/guards.cjs')
function diagnose(r,rows){
 const i=rows.findIndex(b=>b.date===r.origin)
 if(i<0||!passesScreen(rows.at(-1).close,rows.at(-1).volume))return {state:'out of scope'}
 if(!eligible(r.base))return {state:'origin below screen'}
 const o=measure(r,rows)
 if(o.missing||o.hit||r.up!==o.up||r.down!==o.down||r.last!==o.last)return {state:'unverified history'}
 const history=rows.slice(Math.max(0,i-519),i+1),{h,t,either}=spec(r.category)
 const d=either?0:r.direction
 const range=magnitude(history,h,d,t),trend=exhaustion(history,h,d,t),bands=levels(history,h,d,t)
 const flags={magnitude:range.n>=12?range.accept:null,exhaustion:trend.reason?null:trend.accept,levels:bands.reason?null:bands.accept}
 return {state:'reviewed',flags,range,trend,bands}
}
function investigate(m,day,read=prices,roster=new Set(universe(day).symbols)){
 const {db}=m
 db.exec(`CREATE TABLE IF NOT EXISTS investigations(
  id INTEGER PRIMARY KEY, day TEXT, state TEXT, magnitude INTEGER, exhaustion INTEGER, levels INTEGER,
  medianUp REAL,medianDown REAL,support REAL,resistance REAL, FOREIGN KEY (id) REFERENCES misses(id))`)
 const save=db.prepare('INSERT OR IGNORE INTO investigations VALUES (?,?,?,?,?,?,?,?,?,?)')
 const cursor=Number(m.get('diagnosed')||0)
 const end=db.prepare('SELECT max(id) id FROM misses').get().id||0
 const readCases=db.prepare('SELECT * FROM misses WHERE id>? AND id<=? ORDER BY id')
 const bit=x=>x==null?null:Number(x)
 // Commit small batches so a restart resumes the work instead of repeating it.
 let symbol='',rows
 for(let start=cursor;start<end;start+=5000){
  const through=Math.min(end,start+5000)
  const batch=readCases.all(start,through).map(r=>{
   if(symbol!==r.symbol){
    symbol=r.symbol;rows=null
    if(roster.has(symbol))try{rows=read(symbol,day)}catch{}
   }
   const {state,flags,range,bands}=rows?diagnose(r,rows):{state:'unavailable'}
   return [r.id,day,state,bit(flags?.magnitude),bit(flags?.exhaustion),bit(flags?.levels),range?.up?.p50??null,
    range?.down?.p50??null,bands?.support??null,bands?.resistance??null]
  })
  m.transaction(()=>{
   for(const result of batch)save.run(...result)
   m.set('diagnosed',String(Math.max(through,Number(m.get('diagnosed')||0))))
  })
 }
 return db.prepare('SELECT state,count(*) n FROM investigations GROUP BY state').all()
}
function findings(db,b){
 const args=[b.owner,b.firstId,b.lastId]
 const from=' FROM investigations i JOIN misses m USING(id) WHERE m.owner=? AND i.id BETWEEN ? AND ?'
 return db.prepare(`SELECT count(*) reviewed,sum(i.magnitude=0) skippedMagnitude,
   sum(i.exhaustion=0) skippedExhaustion,sum(i.levels=0) skippedLevels`+from+" AND i.state='reviewed'").get(...args)
}
module.exports={investigate,diagnose,findings}
