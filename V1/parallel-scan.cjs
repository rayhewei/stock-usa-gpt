'use strict'
const {Worker,isMainThread,parentPort,workerData}=require('node:worker_threads')
const fs=require('node:fs'),path=require('node:path'),crypto=require('node:crypto'),z=require('node:zlib')
const root=path.join(__dirname,'supervisor','private','scan-cache')
const files=['scan','parallel-scan','research','evolve','calendar','categories','direction','price-file','universe','qualification']
const version=files.map(n=>fs.readFileSync(path.join(__dirname,n+'.cjs'),'utf8')).join('\n')
function hash(symbols,coverage,day,options){
 const h=crypto.createHash('sha256').update(version).update(day).update(JSON.stringify(options))
 for(const s of symbols){
  h.update(JSON.stringify([s,coverage[s]]))
  try{h.update(fs.readFileSync(path.join(__dirname,'../StockData',require('./price-file.cjs').priceFile(s))))}
  catch(e){if(e.code!=='ENOENT')throw e;h.update('missing')}
 }
 return h.digest('hex')
}
function chunk(symbols,coverage,day,options){
 const key=hash(symbols,coverage,day,options)
 const file=path.join(root,key+'.json.gz')
 if(!fs.existsSync(file)){
  const result=require('./scan.cjs').evaluate(symbols,coverage,options)
  if(hash(symbols,coverage,day,options)!==key)throw Error('Price files changed during research')
  const tmp=file+'.'+process.pid+'.tmp'
  fs.writeFileSync(tmp,z.gzipSync(JSON.stringify(result),{level:1}))
  fs.renameSync(tmp,file)
 }
 return file
}
async function run(symbols,coverage,day,warm=false,options={}){
 fs.mkdirSync(root,{recursive:true})
 const batches=[]
 for(let i=0;i<symbols.length;i+=40)batches.push(symbols.slice(i,i+40))
 let cursor=0,done=0
 const results=[]
 function pool(){
  return new Promise((resolve,reject)=>{
   const worker=new Worker(__filename,{workerData:{coverage,day,options}})
   let finished=false
   function dispatch(){
    const i=cursor++
    if(i>=batches.length){finished=true;worker.postMessage(null);return}
    worker.postMessage({i,symbols:batches[i]})
   }
   worker.on('message',({i,file})=>{
    results[i]=file
    if(++done%10===0||done===batches.length)console.log('Research batches',done,'of',batches.length)
    dispatch()
   })
   worker.on('error',reject)
   worker.on('exit',code=>code||!finished?reject(Error('Worker exited '+code)):resolve())
   dispatch()
  })
 }
 await Promise.all(Array.from({length:4},pool))
 if(warm)return
 const combined={}
 for(const file of results){
  const group=JSON.parse(z.gunzipSync(fs.readFileSync(file)))
  for(const [name,list] of Object.entries(group)){
   combined[name]??=[]
   for(const r of list)combined[name].push(r)
  }
 }
 return combined
}
if(!isMainThread)parentPort.on('message',job=>{
 if(!job){parentPort.close();return}
 parentPort.postMessage({i:job.i,file:chunk(job.symbols,workerData.coverage,workerData.day,workerData.options)})
})
module.exports={run}
