'use strict'
const {DatabaseSync}=require('node:sqlite')
const path=require('node:path')
const {work}=require('./assign.cjs')
const {spec,targets,categoryLabel,fromLabel}=require('../categories.cjs')
function review(symbol,origin,category,method){
 const db=new DatabaseSync(path.join(work,'memory.sqlite'),{readOnly:true})
 try{
  db.exec('PRAGMA busy_timeout=10000')
  const rows=db.prepare(`SELECT m.*,i.state,i.magnitude,i.exhaustion,i.levels,i.medianUp,i.medianDown,
   i.support,i.resistance,b.task,a.response FROM misses m LEFT JOIN investigations i USING(id)
   LEFT JOIN batches b ON b.owner=m.owner AND m.id BETWEEN b.firstId AND b.lastId
   LEFT JOIN answers a ON a.task=b.task WHERE m.symbol=? AND m.origin=?
   AND (?='' OR m.category=?) AND (?='' OR m.method=?) ORDER BY m.id`).all(symbol,origin,category,category,method,method)
  const text=['# '+symbol+' failure review · '+origin,'','Diagnostic replay only. Decisions from this review have no forward credit.','']
  if(!rows.length)text.push('No matching recorded miss.')
  const format=x=>x===null?'unavailable':(x*100).toFixed(2)+'%'
  const action=x=>x===null?'Unavailable':x?'Would keep':'Would skip'
  for(const r of rows){
   const {either,h,t,inclusive}=spec(r.category),{bullAbove,bearBelow}=targets(r.base,r.category)
   const up=(inclusive?'at or above $':'above $')+bullAbove,down=(inclusive?'at or below $':'below $')+bearBelow
   const goal=either?up+' or '+down:r.direction>0?up:down
   text.push('## '+categoryLabel(r.category)+' · '+r.method+' · '+(either?'either direction':r.direction===1?'bullish':'bearish'),'',
    'Case '+r.id+' from '+r.source+' assigned to V1-'+r.owner+'. The starting close was $'+r.base+'. The target was '+goal+' within '+h+' sessions through '+r.due+'.','',
    'The best move toward the '+format(t)+' target was '+format(r.best)+'. It fell short by '+(r.shortfall*100).toFixed(2)+' percentage points.','',
    'V1-L flagged '+r.reason+'. This observation is a hypothesis for testing.','',
    '| Research method | Decision | Evidence at the origin |','|---|---|---|',
    '| Magnitude | '+action(r.magnitude)+' | Median upside '+format(r.medianUp)+' and downside '+format(r.medianDown)+' |',
    '| Exhaustion | '+action(r.exhaustion)+' | Impulse and reversal screen |',
    '| Price levels | '+action(r.levels)+' | Support '+(r.support??'unavailable')+' and resistance '+(r.resistance??'unavailable')+' |','',
    'V1-N experiment selected for study — '+r.experiment+'. Owner response — '+(r.response?JSON.parse(r.response).analysis:'pending')+'.','')
  }
  return text.join('\n')
 }finally{db.close()}
}
if(require.main===module){
 const [s,d,c='',m='']=process.argv.slice(2)
 if(!s||!d)throw Error('Supply ticker and origin date, optionally category and method')
 console.log(review(s.toUpperCase(),d,fromLabel(c),m))
}
module.exports={review}
