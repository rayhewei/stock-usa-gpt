const fs=require('node:fs'),{latest,next}=require('./calendar.cjs')
const {deliveryScreen}=require('./verify.cjs')
const {categoryLabel,spec,targets}=require('./categories.cjs')
const {day,alerts,scanned,requested}=require('./summary.json')
const {checks,day:checked}=require('./quote-check.json')
const recipient='U057TNKNXPW'
const token=process.env.SLACK_BOT_TOKEN
function record(a,either,forward){
 const ensemble=process.env.V1_SOURCE==='ensemble'
 const method=ensemble?'V1-E '+a.group:a.method
 const measure=ensemble?'forward accuracy':'historical accuracy'
 const extra=forward?.n?' · Forward '+forward.wins+'/'+forward.n+' ('+(100*forward.wins/forward.n).toFixed(2)+'%)':''
 return method+' — '+a.n+' completed predictions, '+a.wins+' hits, '+(100*a.wins/a.n).toFixed(2)+'% '+measure+
  (either?' (either direction)':'')+extra
}
async function main(){
 if(day!==latest()||day!==checked)throw Error('Stale scan or close checks')
 const allowed=deliveryScreen(day,process.env.V1_SOURCE==='ensemble')
 const warnings=[]
 if(scanned<requested*.9)warnings.push('Less than 90% of the universe was scanned')
 const lines=new Map(),items=[]
 let vision
 if(process.env.V1_VISION_READY==='success'&&process.env.V1_SOURCE!=='ensemble'){
  try{vision=require('./vision/contest.cjs').load()}catch{console.log('Vision evidence unavailable')}
 }
 let decision
 {
  const {canIssue}=require('./lab/forward.cjs')
  if(!process.argv.includes('--preview')&&!canIssue(day))throw Error('Next session already started')
  if(process.env.V1_SOURCE==='ensemble'){
   const {ensemblePass}=require('./supervisor/gate.cjs')
   const state=JSON.parse(require('node:zlib').gunzipSync(fs.readFileSync('results/ledger.json.gz')))
   decision=a=>state.day===day&&ensemblePass(a,state)?{level:2}:null
  }else{
   const audit=require('./supervisor/private/audit.json')
   if(audit.day!==day)throw Error('Stale supervisor audit')
   if(!Array.isArray(audit.notifications))throw Error('Run the two-level supervisor audit before delivery')
   decision=a=>{
    const same=x=>JSON.stringify(x)===JSON.stringify(a)
    const item=audit.notifications.find(x=>same(x.alert))
    if(!item||![1,2].includes(item.level))return null
    if((item.level===2)!==audit.approved.some(same))return null
    return item
   }
  }
 }
 for(const a of alerts){
  const category=categoryLabel(a.category)
  if(!allowed(a)){console.log('Outside option, price or volume screen',a.symbol,category);continue}
  const item=decision(a)
  if(!item){console.log('V1-H withheld',a.symbol,category);continue}
  const {h,either,inclusive}=spec(a.category)
  const {bullAbove,bearBelow}=targets(a.close,a.category)
  if(either&&(a.bullAbove!==bullAbove||a.bearBelow!==bearBelow))throw Error('Invalid '+category+' barriers')
  if(!Number.isSafeInteger(a.n)||a.n<1||!Number.isSafeInteger(a.wins)||a.wins*10<=a.n*9||a.wins>a.n)throw Error('Invalid prediction record')
  if(a.n<5)continue
  if(!/^[A-Z.-]+$/.test(a.symbol)||!['bull','bear'].includes(a.direction)||a.day!==day||a.through!==next(day,h)||!(a.threshold>0))throw Error('Invalid alert')
  if(!checks.some(c=>c.symbol===a.symbol&&c.status==='matched'&&c.close===a.close)){
   warnings.push('Close unconfirmed for '+a.symbol);continue
  }
  const up=a.direction==='bull'
  if(a.category==='D')require('./direction.cjs').firstMove(a)
  if(inclusive&&!either&&Math.abs(a.threshold-(up?bullAbove:bearBelow))>.000001)throw Error('Invalid Category C target')
  const side=either?require('./direction.cjs').label(a):up?'Bullish':'Bearish'
  const upper=(inclusive?'at or above $':'above $')+bullAbove,lower=(inclusive?'at or below $':'below $')+bearBelow
  const target=either?upper+' or '+lower:inclusive?(up?upper:lower):(up?'above $':'below $')+a.threshold
  let confirmation=''
  try{
   if(vision&&require('./vision/contest.cjs').confirmed(vision,a))confirmation=' (V1-I confirmed)'
  }catch{console.log('Invalid vision record ignored')}
  const label=item.level===2?'Level 2 — Forward validated':'Level 1 — Historical opportunity'
  const key=label+' | '+['Category '+category,a.symbol,side,h+' trading days through '+a.through,target+confirmation].join(', ')
  // Methods can share prediction dates. Keep each track record separate.
  if(!lines.has(key))lines.set(key,new Set())
  lines.get(key).add(record(a,either,item.forward))
  if(process.env.V1_DELIVERY_AUDIT==='1')items.push({alert:a,level:item.level,line:[...lines.keys()].indexOf(key)})
 }
 const message=[...lines].map(([line,records])=>line+', '+[...records].join(' | ')).join('\n')
 if(process.argv.includes('--preview')){console.log(lines.size?message:'No alerts');return}
 let accepted
 if(lines.size&&!token)warnings.push('SLACK_BOT_TOKEN missing. Slack delivery disabled.')
 else if(lines.size){
  if(message.length>35000)throw Error('Slack digest too large')
  for(let attempt=0;attempt<2;attempt++){
  const response=await fetch('https://slack.com/api/chat.postMessage',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify({channel:recipient,text:message,unfurl_links:false,unfurl_media:false}),signal:AbortSignal.timeout(25000)})
  if(response.status===429&&!attempt){
   const seconds=Number(response.headers.get('retry-after')||10)
   if(seconds>0&&seconds<=120){
    await new Promise(resolve=>setTimeout(resolve,1000*seconds))
    if(!require('./lab/forward.cjs').canIssue(day))throw Error('Next session already started')
    continue
   }
  }
  const data=await response.json()
  if(!response.ok||!data.ok||!data.channel?.startsWith('D'))throw Error('Slack DM failed: '+(data.error||response.status))
  accepted=data
  break
  }
  fs.writeFileSync('slack-delivered.txt',day)
  console.log('Slack accepted DM for '+lines.size+' signals')
 }
 // Receipt collection is optional. Preserve the existing duplicate marker
 // before recording evidence, even if the research export fails.
 if(process.env.V1_DELIVERY_AUDIT==='1'&&(accepted||(!lines.size&&!warnings.length))){
  try{
   const source=process.env.V1_SOURCE==='ensemble'?'ensemble':'monitor'
   const event=require('./director/deliveries.cjs').receipt({day,source,response:accepted,items})
   fs.writeFileSync('delivery-receipt.json',JSON.stringify(event),{flag:'wx'})
  }catch{console.log('::warning::Delivery evidence unavailable')}
 }
 for(const w of warnings)console.log('::warning::'+w)
 if(warnings.length&&process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n'+warnings.join('\n\n')+'\n')
 if(warnings.length)process.exitCode=1
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
