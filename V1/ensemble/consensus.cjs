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
function qualify(row,stats){
 const d=row.decisions.adaptive
 if(![1,-1].includes(d)||row.votes.includes(null)||row.regime==='unknown')return null
 const group=support(row.votes,d,row.dependent)
 if(group.length<2||row.decisions[group]!==d)return null
 const a=stats[key('adaptive',row.category,d)],b=stats[key(group,row.category,d)]
 if(status(a)==='research'||status(b)==='research')return null
 return {group,wins:b.wins,n:b.n,dates:b.dates,level:status(b),adaptiveWins:a.wins,adaptiveN:a.n}
}
module.exports={names,measures,decide,key,status,support,qualify}
