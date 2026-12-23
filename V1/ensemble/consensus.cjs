'use strict'
const sets=Array.from({length:15},(_,i)=>[0,1,2,3].filter(j=>(i+1)&(1<<j)))
const names=sets.map(s=>s.map(i=>'ABCD'[i]).join(''))
const measures=[...names,...names.filter(s=>s.length>2).map(s=>'majority-'+s),'weighted','stack','adaptive']
function decide(votes){
 const out={}
 for(let k=0;k<sets.length;k++){
  const ids=sets[k],first=votes[ids[0]]
  let sum=0,ok=true
  for(const i of ids){
   const v=votes[i]
   if(v!==1&&v!==-1){ok=false;break}
   sum+=v
  }
  out[names[k]]=ok&&Math.abs(sum)===ids.length?first:0
  if(ids.length>2)out['majority-'+names[k]]=ok?Math.sign(sum):0
 }
 return out
}
function support(votes,d,dependent=false){
 return votes.map((v,i)=>v===d&&!(i===2&&dependent)?'ABCD'[i]:'').join('')
}
function status(s){
 if(!s||s.missing||s.retired||s.n<20||s.dates<20||10*s.wins<=9*s.n)return 'research'
 const stable=['rising','falling'].every(k=>s[k].n>=5&&s[k].wins*10>9*s[k].n)
 if(!stable)return 'research'
 if(s.n>=50&&s.wins===s.n)return 'exceptional'
 if(s.n>=30&&s.wins/s.n>=.95)return 'high'
 return 'qualified'
}
const key=(method,cat,d)=>[method,cat,d].join('/')
function tickerPass(state,symbol,category,d,group){
 if(!symbol||!group||![1,-1].includes(d))return false
 return ['adaptive',group].every(m=>{
  const s=state.byTicker?.[[symbol,m,category,d].join('/')]
  return !!s?.origins&&s.n===s.dates&&Object.keys(s.origins).length===s.n&&s.missing===0&&
   [s,s.rising,s.falling,s.unknown].every(r=>r&&Number.isInteger(r.n)&&Number.isInteger(r.wins)&&r.wins>=0&&r.wins<=r.n)&&
   s.rising.n+s.falling.n+s.unknown.n===s.n&&s.rising.wins+s.falling.wins+s.unknown.wins===s.wins&&status(s)!=='research'
 })
}
// Use the same frozen ballot and ticker evidence at issuance and delivery.
// Market-wide scores and historical replay are research outputs only.
function qualify(row,byTicker){
 const d=row.decisions?.adaptive
 if(![1,-1].includes(d)||!Array.isArray(row.votes)||row.votes.length!==4||
    row.votes.includes(null)||!['rising','falling'].includes(row.regime))return null
 const group=support(row.votes,d,row.dependent)
 if(group.length<2||row.decisions[group]!==d)return null
 if(!tickerPass({byTicker},row.symbol,row.category,d,group))return null
 const record=m=>byTicker[[row.symbol,m,row.category,d].join('/')]
 const a=record('adaptive'),b=record(group)
 return {group,wins:b.wins,n:b.n,dates:b.dates,level:status(b),adaptiveWins:a.wins,adaptiveN:a.n}
}
module.exports={names,measures,decide,key,status,support,qualify,tickerPass}
