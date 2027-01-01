'use strict'
// Read the encrypted GitHub receipt branches independently of the research
// scheduler. Never change its ledgers, alter alerts or contact Slack.
const fs=require('node:fs'),path=require('node:path')
const {sync}=require('../director/receipt-sync.cjs')
const {sources}=require('../director/deliveries.cjs')
const {publish,loadIndex}=require('./build.cjs')
const {recover}=require('./signal-prices.cjs')
const root=path.join(__dirname,'work')
const dir=path.join(root,'web-receipts')
const time=file=>fs.statSync(file,{throwIfNoEntry:false})?.mtimeMs??0
async function refresh(){
 const failed=await sync({dir}).catch(()=>sources)
 const manifest=time(path.join(root,'manifest.js'))
 const changed=sources.some(s=>time(path.join(dir,s+'.json'))>manifest||
   time(path.join(__dirname,'../director/work/receipts',s+'.json'))>manifest)
 // Leave the research timestamp intact when there is no new input.
 if(changed||!manifest)publish()
 const recovered=await recover(loadIndex(path.join(root,'manifest.js'))).catch(()=>0)
 if(recovered)publish()
 console.log(JSON.stringify({receiptSources:sources.length-failed.length,changed,recovered}))
}
if(require.main===module)refresh().catch(()=>{
 console.error('Receipt refresh deferred. Retaining the last complete snapshot.')
 process.exitCode=1
})
