'use strict'
// T runs a bounded search within each scanner series. Fixed historical
// filters are descriptive. The adaptive choice is evaluated only after issue.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict')
const {source,work,read,save}=require('./io.cjs')
const {prices}=require('../learning/scanner.cjs')
const {spec,hitChange}=require('../categories.cjs')
const {eligible:priced,passesScreen}=require('../universe.cjs')
const {counts,rates,firstMove}=require('../direction.cjs')
const {digest,won}=require('../organization/validation.cjs')
const {above90}=require('../qualification.cjs')
const names=['volume','range','continuation','reversal','closeStrength','expansion']
const version=digest(fs.readFileSync(__filename,'utf8').replaceAll('\r',''))
const key=r=>JSON.stringify([r.symbol,r.category,r.method,r.direction])
function features(rows,i,d){
 if(i<20)return []
 const b=rows[i],prior=rows.slice(i-20,i)
 const volume=prior.reduce((n,x)=>n+x.volume,0)/20
 const spread=prior.reduce((n,x)=>n+(x.high-x.low)/x.close,0)/20
 const range=(b.high-b.low)/b.close,trend=d*(b.close/rows[i-5].close-1)
 const body=d*(b.close/b.open-1)
 const loc=b.high===b.low?0:d*((b.close-b.low)/(b.high-b.low)-.5)
 return [volume>0&&b.volume>1.5*volume,spread>=.04,trend>.03&&body>0,
  trend<-.03&&body>0,loc>.25,range>1.5*spread].flatMap((ok,j)=>ok?[names[j]]:[])
}
function choose(stats){
 // Only the prior performance of this exact ticker, method, side and
 // category enters. Prioritize supported records and penalize tiny samples.
 return Object.entries(stats).filter(([,s])=>s.completed>=5)
  .sort(([,a],[,b])=>(b.hits+1)/(b.completed+2)-(a.hits+1)/(a.completed+2)||
   b.completed-a.completed)[0]?.[0]||null
}
// The first daily bar to reach a barrier determines the side. A candle
// reaching both says nothing about the order of its intraday trades.
function firstD(future,base){
 for(const bar of future){
  const up=hitChange(bar.high/base-1,'D'),down=hitChange(1-bar.low/base,'D')
  if(up||down)return {date:bar.date,side:up&&down?'both':up?'up':'down'}
 }
 return {date:'',side:'neither'}
}
function replay(symbol,rows,events,active,day){
 const index=new Map(rows.map((r,i)=>[r.date,i])),groups=new Map(),records=[],proposals=[]
 let n=0,w=0
 for(const [s,category,method,side,origin,base,due,hit] of events){
  const i=index.get(origin),{h}=spec(category),direction=side==='bull'?1:-1
  assert(s===symbol&&['bull','bear'].includes(side)&&due<=day&&rows[i]?.close===base&&rows[i+h]?.date===due,'Mismatched event '+symbol)
  const future=rows.slice(i+1,i+h+1)
  const actual=won({category},{up:Math.max(...future.map(b=>b.high/base-1)),down:Math.max(...future.map(b=>1-b.low/base))},direction)
  assert(actual===!!hit,'Revised historical event '+s)
  n++;w+=Number(actual)
  if(!priced(base))continue
  const first=category==='D'?firstD(future,base):null
  if(first)assert(first.date===hit,'Revised first crossing for '+s)
  const r={symbol,category,method,direction},id=key(r)
  if(!groups.has(id))groups.set(id,{r,stats:{},sideCounts:{},last:''})
  const group=groups.get(id)
  assert(group.last<=origin,'Overlapping scanner replay')
  group.last=due
  for(const name of features(rows,i,direction)){
   const stat=group.stats[name]??={hits:0,completed:0}
   stat.completed++;stat.hits+=Number(actual)
   // Keep this descriptive breakdown outside the frozen proposal's prior.
   if(first)(group.sideCounts[name]??=counts())[first.side]++
  }
 }
 let tested=0
 for(const {r,stats,sideCounts} of groups.values())for(const [filter,c] of Object.entries(stats)){
  tested++
  if(!above90(c.hits,c.completed))continue
  const breakdown=r.category==='D'?firstMove({n:c.completed,wins:c.hits,...rates(sideCounts[filter])}):{}
  records.push({ticker:symbol,category:r.category,method:r.method+' + '+filter,
   direction:r.direction,source:'T',policy:version,...c,...breakdown})
 }
 for(const r of active){
  assert(r.symbol===symbol&&r.origin===day&&rows.at(-1).close===r.base&&passesScreen(r.base,rows.at(-1).volume))
  const stats=groups.get(key(r))?.stats||{}
  const selected=choose(stats),accept=features(rows,rows.length-1,r.direction)
  if(selected&&accept.includes(selected))accept.push('adaptive')
  proposals.push({...r,method:'scanner/'+r.method,accept,selected,prior:stats})
 }
 return {records,tested,n,w,proposals}
}
function snapshot(day){
 return digest([day,['events.csv','scores.csv','universe.csv','summary.json'].map(f=>fs.statSync(source(f)).mtimeMs)])
}
function discovery({day,eligible,closes}){
 const scan=read(source('learning/work/scan.json')),screen=scan.screen
 assert(scan.snapshot===snapshot(day)&&screen.day===day&&screen.coverage>=.9,'Waiting for audited scanner replay')
 const roster=fs.readFileSync(source('universe.csv'),'utf8').trimEnd().split(/\r?\n/).slice(1)
 const symbols=new Map()
 for(const line of roster){
  if(!line.includes(',"scanned",'))continue
  const [s,,,last,,,price]=JSON.parse('['+line+']')
  assert(eligible.has(s)&&last===day&&price===closes.get(s),'Scanner panel changed for '+s)
  symbols.set(s,[])
 }
 assert(symbols.size===read(source('summary.json')).scanned)
 const cache=path.join(work,'discovery.json.gz'),stamp=digest([scan.snapshot,version,screen])
 const prior=read(cache,null)
 if(prior?.stamp===stamp&&prior.hash===digest(prior.data))return prior.data
 const active=new Map()
 for(const r of screen.active){
  if(!active.has(r.symbol))active.set(r.symbol,[])
  active.get(r.symbol).push(r)
 }
 const lines=fs.readFileSync(source('events.csv'),'utf8').trimEnd().split(/\r?\n/)
 assert.equal(lines.shift(),'symbol,category,method,direction,date,close,through,firstHit,extremePct,firstSide,hintHit')
 for(const line of lines)symbols.get(line.slice(1,line.indexOf('"',1))).push(line)
 const result={day,version,scanned:symbols.size,tested:0,n:0,w:0,records:[],proposals:[]}
 for(const [symbol,group] of symbols){
  if(!group.length&&!active.has(symbol))continue
  const bars=prices(symbol,day)
  assert(bars.at(-1).close===closes.get(symbol))
  const out=replay(symbol,bars,group.map(x=>JSON.parse('['+x+']')),active.get(symbol)||[],day)
  for(const k of ['tested','n','w'])result[k]+=out[k]
  result.records.push(...out.records);result.proposals.push(...out.proposals)
 }
 assert(result.n===screen.total&&result.w===screen.hits&&snapshot(day)===scan.snapshot,'Scanner inputs changed during replay')
 save(cache,{stamp,data:result,hash:digest(result)})
 return result
}
module.exports={features,choose,replay,discovery,names,version,key}
