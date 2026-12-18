const fs=require('node:fs'),{latest,next}=require('./calendar.cjs')
const {day,alerts,scanned,requested}=require('./summary.json')
const {checks,day:checked}=require('./quote-check.json')
const recipient='U057TNKNXPW'
const token=process.env.SLACK_BOT_TOKEN
async function main(){
 if(day!==latest()||day!==checked)throw Error('Stale scan or close checks')
 const warnings=[]
 if(scanned<requested*.9)warnings.push('Less than 90% of the universe was scanned')
 const lines=[]
 for(const a of alerts){
  const {h,either}=require('./categories.cjs').spec(a.category)
  const {bullAbove,bearBelow}=require('./categories.cjs').targets(a.close,a.category)
  if(either&&(a.bullAbove!==bullAbove||a.bearBelow!==bearBelow))throw Error('Invalid C barriers')
  if(!/^[A-Z.-]+$/.test(a.symbol)||!['bull','bear'].includes(a.direction)||a.day!==day||a.through!==next(day,h)||!(a.threshold>0&&a.wins*10>a.n*9&&a.wins<=a.n))throw Error('Invalid alert')
  if(!checks.some(c=>c.symbol===a.symbol&&c.status==='matched'&&c.close===a.close)){
   warnings.push('Close unconfirmed for '+a.symbol);continue
  }
  const up=a.direction==='bull'
  const side=either?'C · Either direction ('+(up?'bullish':'bearish')+' hint)':up?'Bullish':'Bearish'
  const target=either?'above $'+bullAbove+' or below $'+bearBelow:(up?'above $':'below $')+a.threshold
  lines.push([a.symbol,side,h+' trading days through '+a.through,target,Number((100*a.wins/a.n).toFixed(2))+(either?'% move hit rate (':'% (')+a.wins+'/'+a.n+', '+a.method+')'].join(', '))
 }
 const message=['V1 research alerts | '+day+' US close',...new Set(lines),'Accuracy is historical since 2026. Small samples may mislead. Targets are underlying prices.'].join('\n')
 if(process.argv.includes('--preview')){console.log(lines.length?message:'No alerts');return}
 if(!token)warnings.push('SLACK_BOT_TOKEN missing. Slack delivery disabled.')
 else if(lines.length){
  if(message.length>35000)throw Error('Slack digest too large')
  const response=await fetch('https://slack.com/api/chat.postMessage',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json; charset=utf-8'},body:JSON.stringify({channel:recipient,text:message,unfurl_links:false,unfurl_media:false}),signal:AbortSignal.timeout(25000)})
  const data=await response.json()
  if(!response.ok||!data.ok||!data.channel?.startsWith('D'))throw Error('Slack DM failed: '+(data.error||response.status))
  fs.writeFileSync('slack-delivered.txt',day)
  console.log('Slack accepted DM for '+lines.length+' signals')
 }
 for(const w of warnings)console.log('::warning::'+w)
 if(warnings.length&&process.env.GITHUB_STEP_SUMMARY)fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY,'\n'+warnings.join('\n\n')+'\n')
 if(warnings.some(w=>!w.startsWith('SLACK_BOT_TOKEN')))process.exitCode=1
}
main().catch(e=>{console.error(e.message);process.exitCode=1})
