'use strict'
// V1-L owns attribution. V1-O stores an append-only record per missed forecast.
const {DatabaseSync}=require('node:sqlite')
const assert=require('node:assert/strict')
const {spec,hitChange}=require('../categories.cjs')
const {next}=require('../calendar.cjs')
const {windowFor}=require('../settlement.cjs')
const {won}=require('../organization/validation.cjs')
const actions={
 opposite:'exhaustion',reversal:'exhaustion',obstacle:'levels',
 shortfall:'magnitude',near:'magnitude',flat:'magnitude'
}
const series=r=>JSON.stringify([r.symbol,r.category,r.method,r.direction])
function investigate(r,o,history){
 const {either,t}=spec(r.category),d=r.direction
 assert(!won(r,o,d),'A win cannot be filed as a miss')
 const best=either?Math.max(o.up,o.down):d===1?o.up:o.down
 const opposite=!either&&hitChange(d===1?o.down:o.up,r.category)
 const reversal=!either&&best>.04&&o.last*d<0
 const prior=history.slice(-21,-1)
 const level=prior.length<20||either?null:d===1?Math.max(...prior.map(b=>b.high)):Math.min(...prior.map(b=>b.low))
 const gap=level===null?null:d*(level/r.base-1)
 const obstacle=gap!==null&&gap>0&&gap<t&&best<gap
 const reason=opposite?'opposite':reversal?'reversal':obstacle?'obstacle':best<=0?'flat':best>=.8*t?'near':'shortfall'
 return {reason,best,shortfall:Math.max(0,t-best),level,experiment:actions[reason]}
}
function measure(r,rows){
 const w=windowFor(rows,r.origin,r.base,r.category,r.due)
 if(!w.bars)return {missing:w.missingReason}
 const o={up:Math.max(...w.bars.map(b=>b.high/r.base-1)),
  down:Math.max(...w.bars.map(b=>1-b.low/r.base)),last:w.bars.at(-1).close/r.base-1}
 return {...o,hit:won(r,o,r.direction)}
}
function memory(file){
 const db=new DatabaseSync(file)
 db.exec(`PRAGMA busy_timeout=10000;
 CREATE TABLE IF NOT EXISTS misses(
  id INTEGER PRIMARY KEY, source TEXT, owner TEXT, symbol TEXT, category TEXT, method TEXT,
  direction INTEGER, origin TEXT, due TEXT, base REAL, up REAL, down REAL, last REAL,
  reason TEXT, best REAL, shortfall REAL, level REAL, experiment TEXT, logged TEXT,
  UNIQUE(source,symbol,category,method,direction,origin));
 CREATE INDEX IF NOT EXISTS by_series ON misses(symbol,category,method,direction,origin);
 CREATE INDEX IF NOT EXISTS by_owner ON misses(owner,id);
 CREATE TABLE IF NOT EXISTS batches(owner TEXT, firstId INTEGER, lastId INTEGER, issued TEXT, task TEXT UNIQUE, data TEXT);
 CREATE TABLE IF NOT EXISTS answers(task TEXT PRIMARY KEY, record TEXT, response TEXT);
 CREATE TABLE IF NOT EXISTS imports(key TEXT PRIMARY KEY, value TEXT);
 CREATE TRIGGER IF NOT EXISTS immutable BEFORE UPDATE ON misses BEGIN SELECT RAISE(ABORT,'Immutable failure'); END;
 CREATE TRIGGER IF NOT EXISTS retain BEFORE DELETE ON misses BEGIN SELECT RAISE(ABORT,'Immutable failure'); END;`)
 const insert=db.prepare('INSERT OR IGNORE INTO misses VALUES(NULL,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)')
 const find=db.prepare('SELECT * FROM misses WHERE source=? AND symbol=? AND category=? AND method=? AND direction=? AND origin=?')
 const fetch=db.prepare('SELECT value FROM imports WHERE key=?'),save=db.prepare('INSERT OR REPLACE INTO imports VALUES(?,?)')
 return {db,get:key=>fetch.get(key)?.value,set:(key,v)=>save.run(key,v),
  transaction(fn){
   db.exec('BEGIN IMMEDIATE')
   try{const x=fn();db.exec('COMMIT');return x}catch(e){db.exec('ROLLBACK');throw e}
  },
  record(r,o,history,day){
   assert(r.due<=day&&history.at(-1)?.date===r.origin&&[1,-1,0].includes(r.direction))
   const a=investigate(r,o,history)
   const {source,owner,symbol,category,method,direction,origin,due,base}=r
   const result=insert.run(source,owner,symbol,category,method,direction,origin,due,base,o.up,o.down,o.last,
    a.reason,a.best,a.shortfall,a.level,a.experiment,day)
   if(!result.changes){
    const old=find.get(source,symbol,category,method,direction,origin)
    assert(old.base===base&&old.due===due&&old.up===o.up&&old.down===o.down&&old.last===o.last,'Revised failure requires review')
   }
   return result.changes
  }}
}
function validCall(r){
 const {h,either}=spec(r.category)
 return (r.direction===1||r.direction===-1||either&&r.direction===0)&&r.base>0&&Number.isFinite(r.base)&&
  r.due===next(r.origin,h)&&/^[A-R]$/.test(r.owner)&&!!r.method&&!!r.symbol
}
module.exports={memory,measure,investigate,series,validCall}
