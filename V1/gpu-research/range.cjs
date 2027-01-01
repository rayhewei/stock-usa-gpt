'use strict'
const fs=require('node:fs'),path=require('node:path')
const {latest}=require('../calendar.cjs')
const {bars}=require('../scan.cjs')
const {signal}=require('../pretrain/run.cjs')
const {record}=require('./trials.cjs')
const {clock}=require('./ticker.cjs')
const signature='7b48c81ea9feada0800d4fd5ac72ddd397fe0fa1766c4745e13b098494040bdd'
const read=f=>JSON.parse(fs.readFileSync(f,'utf8'))
function pair(raw,range,info,day,now){
 if(range.signature!==signature||range.day!==day||info.day!==day||raw.day!==day||raw.signature!==info.signature||
    !clock(day,raw.issuedAt,now)||raw.models[0]!=='control'||new Set(raw.rows.map(r=>r[0])).size!==raw.rows.length||
    Object.keys(range.forecasts).length!==raw.rows.length)throw Error('Unmatched range input')
 return raw.rows.map(([s,close,probs])=>{
  const p=range.forecasts[s]
  if(!p||!(close>0))throw Error('Invalid range row')
  signal(p,2);signal(probs[0],2)
  return [s,close,[probs[0],p]]
 })
}
function main(folder){
 const info=read(path.join(folder,'results.json')),day=latest()
 const root=path.join(__dirname,'work','prospective')
 const source=path.join(root,String(info.seed),day+'.json')
 const store=path.join(root,'range-v1-'+info.seed)
 fs.mkdirSync(store,{recursive:true})
 const data=new Map()
 let rows,raw
 if(fs.existsSync(source)){
  raw=read(source)
  const input=read(path.join(__dirname,'work','input.json'))
  if(input.day!==day)throw Error('Stale range input')
  require('../pretrain/inputs.cjs').validateInput(input)
  rows=pair(raw,read(path.join(folder,'range-live.json')),info,day,new Date())
  for(const [symbol,close] of rows){
   const b=bars(symbol,day)
   if(b.at(-1).close!==close||input.closes[symbol]!==close||
      input.volumes[symbol]!==b.at(-1).volume)throw Error('Revised range input '+symbol)
   data.set(symbol,b)
  }
 }
 record(store,day,['control','rangeV1'],{seed:info.seed,signature},data,rows,raw?.issuedAt)
}
module.exports={pair,signature}
if(require.main===module)main(path.resolve(process.argv[2]))
